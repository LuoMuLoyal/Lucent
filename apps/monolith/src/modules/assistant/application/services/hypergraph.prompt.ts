/**
 * 知识超图谱（TypeDB / TypeQL）的提示词块。
 *
 * 归属：`query_hypergraph` 是**宽模式**（计划 §4.3）——语句由模型自己写，服务端
 * 只做只读 / 单语句 / 超时三道闸门。因此写 TypeQL 的规则必须进**主**提示词：
 * 与 `reason_ontology` 不同，那条链路的 Cypher 由 `cypher-generator.service.ts`
 * 在另一次模型调用里生成，规则就住在生成器旁边；这里没有生成器，模型就是
 * 生成器。
 *
 * 住在 application 而不是 adapters：主提示词在 `prompts.ts` 里拼装，而应用层
 * 不能反向依赖 ACL（ADR-0024 D1）。提示词是产品文案，不是某个适配器的实现细节。
 *
 * 每条硬规则都对应服务端真的会拒绝的一件事（`knowledge_hypergraph` 的
 * `QueryStatement` + `TypeDB 3.15` 的解析器）。这里的语句形状是在真容器上跑通的，
 * 不是照文档猜的。
 *
 * 检索语义：`like` 是**正则搜索**（默认区分大小写，要 `(?i)` 才忽略；不锚定，
 * `"irin"` 也命中 `Ribavirin`），`contains` 是**子串匹配且大小写不敏感**
 * （Unicode case-folding，按字面量用即可，不要在 pattern 里写 `(?i)`）。
 * `fetch` 是终结阶段，`sort` / `limit` 必须写在它之前。
 */

/** 图上真实存在的标签与角色；模型只能从这里取名字。 */
const SCHEMA_BLOCK = [
  'Entities: drug (drugbank-id key, name, cas-number, groups, mass),',
  'molecule (molecule-id key, name — the target/enzyme/carrier, DrugBank BE id or UniProt),',
  'pathway (smpdb-id key, name, category), article (pubmed-id key, citation).',
  'Relations (a relation instance IS the assertion; it has named roles):',
  '- acts-on (substance: drug, target: molecule), owns action, organism',
  '- pathway-membership (pathway: pathway, member: drug) — N-ary once a pathway lists several drugs',
  '- supported-by (assertion: acts-on, source: article)',
  'There is no dosage / product / reaction / interaction type yet: that batch is not ingested, so a statement naming one is refused as a syntax error.',
].join('\n');

/**
 * 四条与"值"有关的规则。
 *
 * `like` 是正则搜索、默认区分大小写、不锚定；`contains` 是子串匹配且大小写不敏感；
 * `limit` 必须写在 `fetch` 之前（`fetch` 是终结阶段）；占位符不能写进字符串内部，
 * 因为渲染器替换的是一整段带引号的字面量。
 */
const VALUE_RULES = [
  '- Literal values go through `params`, never inline: write `?drug` in the statement and pass `{"drug": "Warfarin"}`. The server renders each placeholder as one quoted TypeQL literal, so you never write quotes or escapes yourself.',
  '- `contains` is a substring match AND case-insensitive (unicode case-folding): `$n contains ?pattern` with `{"pattern": "warfarin"}` also matches `(R)-warfarin`. Do not put `(?i)` in a `contains` pattern — it is unnecessary and matches a literal `(?i)`.',
  '- `like` is a REGEX SEARCH: unanchored, and case-SENSITIVE unless you write `(?i)`. `{"pattern": "irin"}` matches `Ribavirin` and `Cefapirin`; `{"pattern": "(?i)warfarin"}` also matches `(R)-warfarin` and `R,S-Warfarin alcohol`. No `.*` is needed — the pattern is not anchored.',
  '- Do not put a `?` placeholder inside a string literal. The renderer substitutes a whole quoted literal, so `"(?i)?drug"` becomes `"(?i)"Lepirudin""` and the statement fails to parse. The pattern is a value, not a fragment.',
  '- Order matters: `match` first, then `reduce` / `sort` / `limit`, and `fetch` LAST. `fetch` is a terminal stage, so `... fetch { ... }; limit 5;` is a parse error — and the error says `expected EOI or END`, not "fetch must be last". Put `limit` before `fetch`.',
].join('\n');

/**
 * 两图分工（计划 §五 P4 的先期版本）。
 *
 * 不写这段，模型会拿一个能跑的工具去答任何问题：二元问题被塞进超图、n 元问题被
 * 塞进 Cypher，两种都会给出"查不到"的答案——而"查不到"在这种边界上恰恰是最
 * 容易读错的一句话。
 */
const DIVISION_BLOCK = [
  'Which graph answers which question:',
  '- Use `reason_ontology` / `reason_rules` for pairwise drug–drug or drug–protein questions (interaction, inhibitor vs substrate, ATC class membership) and for anything that must cite a `prov` id: that graph is the typed 2-node ontology and its edges carry provenance.',
  '- Use `query_hypergraph` when the fact needs MORE THAN TWO PARTICIPANTS AT ONCE, or needs aggregation: drug × target × action × organism from one observation, a pathway and the drugs it contains, counts of drugs per group. Expressing those as pairs throws away exactly the context that makes them true.',
  '- If both could answer, prefer the one whose rows the question names. A "does A interact with B" question is pairwise; "what does A do to target T, in which organism" is not.',
].join('\n');

const LEFTOVER_EVIDENCE_NOTE =
  'Evidence: `article` and `supported-by` exist in the schema but carry no rows yet, so a statement joining through `supported-by` returns zero rows. Report that as "the evidence layer is not ingested yet" — never as "there is no source for this claim". When `evidence` in a result is empty and the rows are not, say the rows came back without a source article rather than presenting them as sourced.';

/** 已验证的语句样例：每条都在 P0 数据上真的跑通过。 */
const FEW_SHOTS = [
  {
    question: 'What does Lepirudin do to its target, in which organism?',
    typeql: [
      'match',
      '$d isa drug, has name $dn; $dn like ?pattern;',
      '$a (substance: $d, target: $m) isa acts-on, has action $act, has organism $org;',
      '$m has name $mn;',
      'fetch { "drug": $dn, "target": $mn, "action": $act, "organism": $org };',
    ].join('\n'),
    params: '{ "pattern": "(?i)lepirudin" }',
    note: 'one relation instance carries target + action + organism together — this is what pairs cannot hold',
  },
  {
    question: 'Which other drugs act on the same target as Lepirudin?',
    typeql: [
      'match',
      '$d isa drug, has drugbank-id $id; $id == "DB00001";',
      '$a (substance: $d, target: $m) isa acts-on, has action $act;',
      '$m has name $mn;',
      '$b (substance: $other, target: $m) isa acts-on;',
      '$other has name $on; $on != "Lepirudin";',
      'fetch { "target": $mn, "action": $act, "other": $on };',
    ].join('\n'),
    params: '(none)',
    note: 'the shared target is the join; both sides name their role explicitly',
  },
  {
    question: 'Which pathway is this drug a member of, and what else is in it?',
    typeql: [
      'match',
      '$d isa drug, has name $dn; $dn like ?pattern;',
      '$pm (pathway: $pw, member: $d) isa pathway-membership;',
      '$pw has name $pname;',
      '$pm2 (pathway: $pw, member: $other) isa pathway-membership;',
      '$other has name $on;',
      'fetch { "pathway": $pname, "drug": $on };',
    ].join('\n'),
    params: '{ "pattern": "(?i)lepirudin" }',
    note: 'membership is a relation with a pathway role — the pathway is a participant, not a label on the drug; the second membership clause is what returns the other members, and in a sparse sample it may only return the drug itself',
  },
  {
    question: 'How many drugs are in each group?',
    typeql: [
      'match',
      '$d isa drug;',
      '$d has groups $g;',
      'reduce $drugs = count($d) groupby $g;',
    ].join('\n'),
    params: '(none)',
    note: 'aggregation lives in `reduce`; there is no `count` clause, and every variable `reduce` names must be bound by the `match` above it',
  },
  {
    question: "What are this drug's identifiers?",
    typeql: [
      'match',
      '$d isa drug, has name $dn; $dn like ?pattern;',
      '$d has drugbank-id $id;',
      '$d has cas-number $cas;',
      'fetch { "drug": $dn, "id": $id, "cas": $cas };',
    ].join('\n'),
    params: '{ "pattern": "(?i)lepirudin" }',
    note: 'a projection without `fetch` returns concept rows; `fetch` is what makes the answer readable',
  },
];

/**
 * 提示词块本身。只在 `query_hypergraph` 被绑定的那一轮追加：工具不在候选集里
 * 却给它写规则，等于用一段无法执行的指令占掉上下文。
 */
export function buildHypergraphTypeqlPrompt(): string {
  return [
    '## Knowledge hypergraph (TypeQL)',
    '',
    '`query_hypergraph` runs ONE read-only TypeQL statement against a TypeDB hypergraph of DrugBank. Here a relation is not an edge with properties: it is an assertion with several named roles, and observations (an action, the organism it was observed in) belong to that assertion rather than to either participant.',
    '',
    'Statement rules (the executor refuses the statement when one is broken):',
    '- Exactly one statement, opening with `match`, ending with `;`. No `insert`, `delete`, `update`, `define` or `undefine`.',
    '- Only the labels below exist. An invented type or role name is refused before it runs.',
    VALUE_RULES,
    '',
    'Schema:',
    SCHEMA_BLOCK,
    '',
    DIVISION_BLOCK,
    '',
    LEFTOVER_EVIDENCE_NOTE,
    '',
    'Worked statements (all verified against the live store):',
    ...FEW_SHOTS.flatMap((example, index) => [
      `${String(index + 1)}. ${example.question}`,
      '```typeql',
      example.typeql,
      '```',
      `   params: ${example.params} — ${example.note}`,
    ]),
  ].join('\n');
}
