import type { Positioning } from "./positioning";
import { Reveal } from "./Reveal";
import { Subtitle } from "./Subtitle";

const specFirstCopy: Record<Positioning, { heading: string; subtitle: string }> = {
	control: {
		heading: "It keeps the thread.",
		subtitle:
			"A suggestion is drawn from the note you wrote and the knowledge graph. You see it before anything is saved.",
	},
	compounding: {
		heading: "It keeps the thread.",
		subtitle:
			"What you write stays with you. The next suggestion can start from it, and it still waits for you to confirm.",
	},
};

function CodePanel({ children }: { children: React.ReactNode }) {
	return (
		<div className="rounded-lg border border-border bg-container-card-bg p-6">
			<pre className="font-mono text-xs leading-7 break-words whitespace-pre-wrap">{children}</pre>
		</div>
	);
}

export function SpecFirst({ positioning }: { positioning: Positioning }) {
	const copy = specFirstCopy[positioning];
	return (
		<section id="workflow" className="scroll-mt-16 border-b border-border-muted">
			<div className="mx-auto grid max-w-[1200px] items-start gap-12 px-6 py-12 sm:py-24 md:grid-cols-2">
				<Reveal>
					<p className="label-mono">01 / A note and a suggestion</p>
					<h2 className="font-display mt-5 text-2xl leading-tight font-normal sm:text-3xl">
						{copy.heading}
					</h2>
					<Subtitle className="mt-6">{copy.subtitle}</Subtitle>
				</Reveal>
				<Reveal delay={90}>
					<CodePanel>
						<span className="text-text-muted">$ luminous ask &quot;what should I look at?&quot;</span>
						{"\n\n"}
						<span className="text-text-default">note        this morning</span>
						{"\n"}
						<span className="text-text-default">suggestion  ready</span>
						{"\n"}
						<span className="text-text-default">graph       2 connections</span>
						{"\n\n"}
						<span className="text-primary">✓ Waiting for you to confirm.</span>
					</CodePanel>
				</Reveal>
			</div>
		</section>
	);
}

export function Isolation() {
	return (
		<section id="isolation" className="scroll-mt-16 border-b border-border-muted">
			<div className="mx-auto grid max-w-[1200px] items-start gap-12 px-6 py-12 sm:py-24 md:grid-cols-2">
				<Reveal delay={90} className="md:order-2">
					<p className="label-mono">02 / Several things at once</p>
					<h2 className="font-display mt-5 text-2xl leading-tight font-normal sm:text-3xl">
						Several things at once.&nbsp;
					</h2>
					<Subtitle className="mt-6">
						More than one agent can work in the background. Each change still waits until you agree.
					</Subtitle>
				</Reveal>
				<Reveal className="md:order-1">
					<CodePanel>
						<span className="text-text-muted">$ luminous</span>
						{"\n\n"}
						<span className="text-text-default">notes        reading what you wrote</span>
						{"\n"}
						<span className="text-text-default">graph        2 connections</span>
						{"\n"}
						<span className="text-text-default">suggestion   ready when you are</span>
						{"\n\n"}
						<span className="text-primary">
							3 things in progress. Each one waits for you.
						</span>
					</CodePanel>
				</Reveal>
			</div>
		</section>
	);
}
