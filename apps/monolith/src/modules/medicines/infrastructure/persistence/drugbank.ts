import { Injectable } from '@nestjs/common';
import { or } from '@prisma/orm-postgres/orm-client';
import { PrismaService } from '../../../../prisma/index.js';
import type {
  DrugbankDrug,
  DrugbankDrugTarget,
  DrugbankStructure,
  DrugbankTarget,
} from '../../../../common/contracts/prisma.js';
import {
  composeSubtitle,
  detectMatchedBy,
  firstNonEmpty,
  toDrugbankExternalLinks,
  toPagination,
  toStringList,
  toStringListOrNull,
  truncateText,
  uniqueNonEmptyStrings,
} from '../../application/read_models/medicine-card.format.js';
import type {
  MedicinesSourceReader,
  MedicineSearchCriteria,
  MedicineSearchResultLike,
} from '../../application/ports/knowledge.js';
import type {
  DrugbankMedicineDetail,
  MedicineDetailView,
  MedicineSequenceView,
} from '../../application/ports/knowledge-view.js';

/** A drug→target edge with its target row eagerly loaded. */
type DrugbankDrugTargetWithTarget = DrugbankDrugTarget & {
  target: DrugbankTarget;
};

function hasLoadedTarget<TTarget>(
  target: TTarget | null | undefined,
): target is TTarget {
  return target != null;
}

/**
 * `drugbank_drug_targets.relation_kind` doubles as provenance: the CSV import
 * writes its dataset name (`all`, `pharmacologically_active`), while the XML
 * import writes the real relationship type (`target`, `enzyme`, `carrier`,
 * `transporter`).
 */
const CSV_RELATION_KINDS = new Set(['all', 'pharmacologically_active']);

function isCsvRelation(relationKind: string | null): boolean {
  return relationKind !== null && CSV_RELATION_KINDS.has(relationKind);
}

@Injectable()
export class DrugbankMedicinesService implements MedicinesSourceReader<MedicineDetailView> {
  constructor(private readonly prisma: PrismaService) {}

  async search(
    criteria: MedicineSearchCriteria,
  ): Promise<MedicineSearchResultLike> {
    const drugs = this.searchQuery(criteria.q);
    const skip = (criteria.page - 1) * criteria.pageSize;

    const [rows, counted] = await Promise.all([
      drugs
        // `groups` and `synonyms` moved from JsonB columns to relation tables, so
        // a search result now needs them selected explicitly.
        .include('groupRows', (groups) => groups.select('groupName'))
        .include('synonymRows', (synonyms) => synonyms.select('synonym'))
        .orderBy((row) => row.name.asc())
        .offset(skip)
        .limit(criteria.pageSize)
        .all(),
      drugs.aggregate((agg) => ({ n: agg.count() })),
    ]);

    return {
      items: rows.map((row) => this.toSearchItem(row, criteria.q)),
      pagination: toPagination(criteria.page, criteria.pageSize, counted.n),
    };
  }

  async getDetail(id: string): Promise<MedicineDetailView | null> {
    const row = await this.prisma.orm.DrugbankDrug.where({ drugbankId: id })
      .include('targetRelations', (relations) =>
        relations
          .include('target')
          .orderBy((relation) => relation.createdAt.asc()),
      )
      .include('structure')
      // Promoted to relation tables: these used to be JsonB columns on the
      // drug row. `limit` caps the interaction list because a well-studied drug
      // can carry hundreds of partners and the detail page shows a summary,
      // not the whole graph (that is the ego-graph endpoint's job).
      .include('groupRows')
      .include('synonymRows', (synonyms) =>
        synonyms.select('synonym').orderBy((synonym) => synonym.synonym.asc()),
      )
      .include('externalIdentifierRows', (identifiers) =>
        identifiers.orderBy((identifier) => identifier.resource.asc()),
      )
      .include('interactions', (interactions) =>
        interactions
          .select('interactsWithId', 'interactsWithName', 'description')
          .orderBy((interaction) => interaction.interactsWithId.asc())
          .limit(200),
      )
      .first();

    if (!row) {
      return null;
    }

    const sequenceSummary = await this.countSequences(
      row.drugbankId,
      row.targetRelations.filter(
        (relation): relation is DrugbankDrugTargetWithTarget =>
          hasLoadedTarget(relation.target),
      ),
    );

    const detail: DrugbankMedicineDetail = {
      kind: 'drugbank',
      drugType: row.drugType,
      state: row.state,
      description: row.description,
      indication: row.indication,
      mechanismOfAction: row.mechanismOfAction,
      pharmacodynamics: row.pharmacodynamics,
      toxicity: row.toxicity,
      metabolism: row.metabolism,
      absorption: row.absorption,
      halfLife: row.halfLife,
      proteinBinding: row.proteinBinding,
      routeOfElimination: row.routeOfElimination,
      volumeOfDistribution: row.volumeOfDistribution,
      clearance: row.clearance,
      groups: row.groupRows.map((group) => group.groupName),
      categories: toStringList(row.categories),
      atcCodes: toStringList(row.atcCodes),
      synonyms: row.synonymRows.map((synonym) => synonym.synonym),
      foodInteractions: toStringList(row.foodInteractions),
      drugInteractions: row.interactions
        // The API contract requires a description; a row without one carries no
        // explanation and is dropped rather than emitted as an empty string.
        .filter(
          (
            interaction,
          ): interaction is typeof interaction & {
            description: string;
          } => interaction.description != null,
        )
        .map((interaction) => ({
          drugbankId: interaction.interactsWithId,
          description: interaction.description,
        })),
      targets: this.toTargets(
        row.targetRelations.filter(
          (relation): relation is DrugbankDrugTargetWithTarget =>
            hasLoadedTarget(relation.target),
        ),
      ),
      externalIdentifiers: row.externalIdentifierRows.map((identifier) => ({
        resource: identifier.resource,
        identifier: identifier.identifier,
      })),
      externalLinks: toDrugbankExternalLinks(row.externalLinks),
      sequenceSummary,
      structure: this.toStructure(row.structure),
    };

    return {
      id: row.drugbankId,
      source: 'drugbank',
      name: row.name,
      subtitle: this.toSubtitle(row),
      detail,
    };
  }

  /**
   * Loads every sequence reachable from one drug: the drug's own chains plus
   * the protein and coding-gene sequences of its targets.
   *
   * Deliberately a separate call from `getDetail` — a well-studied drug carries
   * tens of thousands of characters here (Imatinib's 28 targets average ~1130 aa
   * of protein each), which has no business riding along with every page load.
   */
  async getSequences(id: string): Promise<MedicineSequenceView | null> {
    const row = await this.prisma.orm.DrugbankDrug.where({ drugbankId: id })
      .select('drugbankId')
      .include('targetRelations', (relations) =>
        relations.include('target', (target) => target.select('uniprotId')),
      )
      .first();

    if (!row) {
      return null;
    }

    const uniprotIds = this.resolveTargetUniprotIds(
      row.targetRelations.filter(
        (
          relation,
        ): relation is typeof relation & {
          target: { uniprotId: string | null };
        } => hasLoadedTarget(relation.target),
      ),
    );

    const [drugRows, targetRows] = await Promise.all([
      this.prisma.orm.DrugbankDrugSequence.where({ drugbankId: id })
        .orderBy((sequence) => sequence.description.asc())
        .all(),
      uniprotIds.length === 0
        ? Promise.resolve([])
        : this.prisma.orm.DrugbankTargetSequence.where((sequence) =>
            sequence.uniprotId.in(uniprotIds),
          )
            .orderBy([
              (sequence) => sequence.uniprotId.asc(),
              (sequence) => sequence.sourceDataset.asc(),
            ])
            .all(),
    ]);

    return {
      id: row.drugbankId,
      source: 'drugbank',
      drug: drugRows.map((sequence) => ({
        description: sequence.description,
        length: sequence.length,
        sequence: sequence.sequence,
      })),
      targets: targetRows.map((sequence) => ({
        uniprotId: sequence.uniprotId,
        targetName: sequence.targetName,
        dataset: sequence.sourceDataset,
        length: sequence.length,
        sequence: sequence.sequence,
      })),
    };
  }

  /**
   * Maps the computed-structure row onto the wire block.
   *
   * Returns null when the drug has no structure row at all, so the client can
   * tell "no descriptors" apart from "descriptors that happen to be blank".
   */
  private toStructure(structure: DrugbankStructure | null) {
    if (!structure) {
      return null;
    }

    return {
      smiles: structure.smiles,
      inchiKey: structure.inchiKey,
      inchiIdentifier: structure.inchiIdentifier,
      formula: structure.formula,
      iupacName: structure.jchemIupac,
      molecularWeight: structure.molecularWeight,
      exactMass: structure.exactMass,
      logP: structure.jchemLogp,
      polarSurfaceArea: structure.jchemPolarSurfaceArea,
      polarizability: structure.jchemAveragePolarizability,
      refractivity: structure.jchemRefractivity,
      alogpsLogP: structure.alogpsLogp,
      alogpsLogS: structure.alogpsLogs,
      alogpsSolubility: structure.alogpsSolubility,
      pka: structure.jchemPka,
      pkaStrongestAcidic: structure.jchemPkaStrongestAcidic,
      pkaStrongestBasic: structure.jchemPkaStrongestBasic,
      formalCharge: structure.jchemFormalCharge,
      physiologicalCharge: structure.jchemPhysiologicalCharge,
      neutralCharge: structure.jchemNeutralCharge,
      averageNeutralMicrospeciesCharge:
        structure.jchemAverageNeutralMicrospeciesCharge,
      atomCount: structure.jchemAtomCount,
      ringCount: structure.jchemNumberOfRings,
      rotatableBondCount: structure.jchemRotatableBondCount,
      acceptorCount: structure.jchemAcceptorCount,
      donorCount: structure.jchemDonorCount,
      ruleOfFive: structure.jchemRuleOfFive,
      veberRule: structure.jchemVeberRule,
      ghoseFilter: structure.jchemGhoseFilter,
      mddrLikeRule: structure.jchemMddrLikeRule,
      bioavailability: structure.jchemBioavailability,
      salts: toStringListOrNull(structure.salts),
    };
  }

  /**
   * Counts available sequences without loading any sequence text.
   *
   * The target count needs the ids first, so it costs one extra query; that is
   * still far cheaper than pulling the sequences just to label a section.
   */
  private async countSequences(
    drugbankId: string,
    targetRelations: DrugbankDrugTargetWithTarget[],
  ) {
    const uniprotIds = this.resolveTargetUniprotIds(targetRelations);

    const [drugChainCount, targetSequenceCount] = await Promise.all([
      this.prisma.orm.DrugbankDrugSequence.where({ drugbankId }).aggregate(
        (agg) => ({ n: agg.count() }),
      ),
      uniprotIds.length === 0
        ? Promise.resolve({ n: 0 })
        : this.prisma.orm.DrugbankTargetSequence.where((sequence) =>
            sequence.uniprotId.in(uniprotIds),
          ).aggregate((agg) => ({ n: agg.count() })),
    ]);

    if (drugChainCount.n === 0 && targetSequenceCount.n === 0) {
      return null;
    }

    return {
      drugChainCount: drugChainCount.n,
      targetSequenceCount: targetSequenceCount.n,
    };
  }

  /**
   * Collects the distinct UniProt ids of a drug's target relations.
   *
   * Shared by `getSequences` (which fetches the target sequences) and
   * `countSequences` (which only needs the ids for a count query), so the
   * dedup + trimming logic lives in exactly one place. The parameter is the
   * projection both call sites already produce (`getSequences` selects only
   * `target.uniprotId`; `countSequences` gets the full include).
   */
  private resolveTargetUniprotIds(
    relations: Array<{ target: { uniprotId: string | null } }>,
  ): string[] {
    return uniqueNonEmptyStrings(
      relations.map((relation) => relation.target.uniprotId ?? ''),
      Number.MAX_SAFE_INTEGER,
    );
  }

  /**
   * Builds the search query for DrugBank drugs.
   *
   * `searchText` is the primary discovery field — a pre-built text blob (see
   * import script `drugbank_drugs.py`) that already carries the drug name,
   * CAS number, UNII, secondary IDs, groups, and the first 20 synonyms, so a
   * single `ilike` over it covers almost every query. The business fields
   * (`name` / `casNumber` / `unii`) are kept as a nested fallback OR for rows
   * whose `searchText` is empty (import gaps), not as a parallel matching
   * path.
   *
   * `searchText` is deliberately absent from `matchedBy` in search items: it
   * is an internal index, and its content is already decomposed into the
   * business fields the client actually highlights.
   */
  private searchQuery(q: string) {
    if (!q) {
      return this.prisma.orm.DrugbankDrug;
    }

    const pattern = `%${q}%`;
    return this.prisma.orm.DrugbankDrug.where((row) =>
      or(
        row.searchText.ilike(pattern),
        or(
          row.name.ilike(pattern),
          row.casNumber.ilike(pattern),
          row.unii.ilike(pattern),
        ),
      ),
    );
  }

  private toSearchItem(
    row: DrugbankDrug & {
      groupRows: { groupName: string }[];
      synonymRows: { synonym: string }[];
    },
    query: string,
  ) {
    const tags = uniqueNonEmptyStrings(
      [
        ...row.groupRows.map((group) => group.groupName),
        ...toStringList(row.categories),
        ...toStringList(row.atcCodes),
      ],
      4,
    );

    const synonymList = row.synonymRows.map((synonym) => synonym.synonym);
    return {
      id: row.drugbankId,
      source: 'drugbank' as const,
      name: row.name,
      subtitle: this.toSubtitle(row),
      summary: truncateText(firstNonEmpty(row.description, row.indication)),
      tags,
      imageUrl: null,
      // `searchText` is an internal index field (its content is a
      // concatenation of name/CAS/UNII/ids/groups/synonyms), so feeding it to
      // `detectMatchedBy` would report a duplicate match for every business
      // field hit — exclude it and let only the real business keys win.
      matchedBy: detectMatchedBy(query, [
        { key: 'name', value: row.name },
        { key: 'casNumber', value: row.casNumber },
        { key: 'unii', value: row.unii },
        ...synonymList.map((synonym) => ({
          key: 'synonyms',
          value: synonym,
        })),
      ]),
    };
  }

  private toSubtitle(
    row: DrugbankDrug & { groupRows: { groupName: string }[] },
  ): string | null {
    return composeSubtitle(
      row.casNumber ? `CAS ${row.casNumber}` : null,
      ...row.groupRows.map((group) => group.groupName).slice(0, 2),
      row.drugType,
    );
  }

  /**
   * Flattens the `drugbank_drug_targets` join rows into a single target list.
   *
   * The same target can legitimately appear once per `relation_kind` (target,
   * enzyme, carrier, transporter) — those are kept as separate entries because
   * each edge carries its own `actions`.
   *
   * Rows tagged `all` come from the CSV export, which has no `Actions` column
   * and no relationship typing. Where the XML has already described the same
   * drug→target pair, the CSV row is a strictly poorer duplicate and is
   * dropped; CSV rows describing pairs the XML does not mention are kept.
   */
  private toTargets(relations: DrugbankDrugTargetWithTarget[]) {
    if (relations.length === 0) {
      return null;
    }

    const xmlCoveredTargetIds = new Set(
      relations
        .filter((relation) => !isCsvRelation(relation.relationKind))
        .map((relation) => relation.targetId),
    );

    const targets = relations
      .filter(
        (relation) =>
          !isCsvRelation(relation.relationKind) ||
          !xmlCoveredTargetIds.has(relation.targetId),
      )
      .map((relation) => ({
        name: relation.target.name,
        geneName: relation.target.geneName,
        uniprotId: relation.target.uniprotId,
        uniprotTitle: relation.target.uniprotTitle,
        species: relation.target.species,
        pdbIds: toStringListOrNull(relation.target.pdbIds),
        actions: toStringListOrNull(relation.actions),
        knownAction: relation.knownAction,
        relationKind: relation.relationKind,
      }));

    return targets.length > 0 ? targets : null;
  }
}
