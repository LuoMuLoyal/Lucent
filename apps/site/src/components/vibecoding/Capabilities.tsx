import type { Positioning } from "./positioning";
import { Reveal } from "./Reveal";

type Card = { n: string; title: string; body: string; tag?: string };

const sharedCards = {
	workspaces: {
		n: "02",
		title: "Parallel tasks",
		body: "Tasks can run in parallel. The model is called when one needs handling.",
	},
	changeStream: {
		n: "03",
		title: "Your layout",
		body: "Keep the cards you use and put them in the order you want.",
	},
	questions: {
		n: "04",
		title: "You confirm",
		body: "A change waits until you agree.",
	},
	models: {
		n: "06",
		title: "MCP and skills",
		body: "Add a connection or a skill when you want another capability.",
	},
} satisfies Record<string, Card>;

const CARDS: Record<Positioning, Card[]> = {
	control: [
		{
			n: "01",
			title: "Context from notes",
			body: "Luminous keeps notes and records together as working context.",
		},
		sharedCards.workspaces,
		sharedCards.changeStream,
		sharedCards.questions,
		{
			n: "05",
			title: "Knowledge graph",
			body: "The suggestion draws on your notes and the graph together.",
		},
		sharedCards.models,
	],
	compounding: [
		{
			n: "01",
			title: "Context builds up",
			body: "What you write stays in context and can shape the next suggestion.",
		},
		sharedCards.workspaces,
		sharedCards.changeStream,
		sharedCards.questions,
		{
			n: "05",
			title: "Skills",
			body: "Teach a way of working once. Luminous can use it again.",
		},
		sharedCards.models,
		{
			n: "07",
			title: "Add a capability",
			body: "MCP servers and skills extend what Luminous can do.",
		},
	],
};

export function Capabilities({ positioning }: { positioning: Positioning }) {
	const cards = CARDS[positioning];
	return (
		<section id="capabilities" className="scroll-mt-16 border-b border-border-muted">
			<div className="mx-auto max-w-[1200px] px-6 py-12 sm:py-24">
				<Reveal>
					<p className="label-mono">Capabilities</p>
					<h2 className="font-display mt-4 text-2xl font-normal sm:text-3xl">
						What it can do
					</h2>
				</Reveal>
				<Reveal delay={80}>
					<div className="mt-12 -mr-6 flex snap-x gap-5 overflow-x-auto pr-6 pb-2">
						{cards.map((c) => (
							<article
								key={c.n}
								className="w-[240px] shrink-0 snap-start rounded-lg border border-border bg-background p-5"
							>
								<p className="text-[13.2px] tracking-widest text-text-muted">[ {c.n} ]</p>
								<h3 className="mt-6 flex flex-wrap items-center gap-2 text-sm font-semibold">
									{c.title}
									{c.tag && (
										<span className="rounded-sm border border-primary-muted bg-primary-subtle px-1.5 py-0.5 text-[11px] font-normal tracking-[0.05em] text-primary uppercase">
											{c.tag}
										</span>
									)}
								</h3>
								<p className="mt-3 text-xs leading-relaxed text-text-muted">{c.body}</p>
							</article>
						))}
					</div>
				</Reveal>
			</div>
		</section>
	);
}
