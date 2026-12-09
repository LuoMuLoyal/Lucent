import { BookOpenText, ListTodo, ListTree, View } from "lucide-react";
import type { Positioning } from "./positioning";
import { Reveal } from "./Reveal";
import { Subtitle } from "./Subtitle";

const transparency = {
	n: "01",
	Icon: View,
	title: "See the reason",
	body: "A suggestion shows why it is there. You can read that before you do anything else.",
};

const parallelism = {
	n: "03",
	Icon: ListTree,
	title: "Several things at once",
	body: "More than one agent can work in the background. You still confirm each change.",
};

const COPY: Record<
	Positioning,
	{ heading: string; subtitle: string; principles: (typeof transparency)[] }
> = {
	control: {
		heading: "You stay in charge",
		subtitle: "Luminous can prepare the next step. You decide whether it happens.",
		principles: [
			transparency,
			{
				n: "02",
				Icon: ListTodo,
				title: "You confirm",
				body: "A change waits until you agree. Nothing is saved before that.",
			},
			parallelism,
			{
				n: "04",
				Icon: BookOpenText,
				title: "It keeps the thread",
				body: "The suggestion comes from your notes and the knowledge graph, not from the last sentence alone.",
			},
		],
	},
	compounding: {
		heading: "It keeps the thread",
		subtitle: "What you write today is there tomorrow, when the next suggestion is ready.",
		principles: [
			transparency,
			{
				n: "02",
				Icon: ListTodo,
				title: "You confirm",
				body: "A change waits until you agree. Nothing is saved before that.",
			},
			parallelism,
			{
				n: "04",
				Icon: BookOpenText,
				title: "Tomorrow still has today",
				body: "The next suggestion can use what you already wrote.",
			},
		],
	},
};

export function Principles({ positioning }: { positioning: Positioning }) {
	const copy = COPY[positioning];
	return (
		<section
			id="features"
			className="scroll-mt-16 border-b border-border-muted bg-container-header-bg"
		>
			<div className="mx-auto max-w-[1200px] px-6 py-12 sm:py-24">
				<Reveal>
					<p className="label-mono">Foundational principles</p>
					<h2 className="font-display mt-4 text-2xl font-normal sm:text-3xl lg:whitespace-nowrap">
						{copy.heading}
					</h2>
					<Subtitle className="subtitle-wide mt-5">{copy.subtitle}</Subtitle>
				</Reveal>
				<div className="mt-8 grid grid-cols-1 gap-4 sm:mt-16 sm:grid-cols-2 lg:grid-cols-4">
					{copy.principles.map((p, i) => (
						<Reveal key={p.n} delay={i * 70} className="h-full">
							<article className="h-full rounded-lg border border-border bg-container-card-bg p-5">
								<p.Icon className="text-primary" size={24} strokeWidth={1.5} aria-hidden="true" />
								<h3 className="mt-6 text-sm font-semibold">{p.title}</h3>
								<p className="mt-3 text-xs leading-relaxed text-text-muted">{p.body}</p>
							</article>
						</Reveal>
					))}
				</div>
			</div>
		</section>
	);
}
