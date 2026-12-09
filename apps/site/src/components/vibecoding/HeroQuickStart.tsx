import { InstallPicker } from "./InstallPicker";
import { site } from "@/lib/sites";

function StepCard({
	title,
	description,
	children,
}: {
	title: string;
	description?: string;
	children?: React.ReactNode;
}) {
	return (
		<div className="rounded-md border border-border bg-container-workspace-bg p-4">
			<div className="flex items-baseline gap-3">
				<h2 className="text-sm font-semibold">{title}</h2>
			</div>
			{description ? (
				<p className="mt-1.5 text-xs leading-relaxed text-text-muted">{description}</p>
			) : null}
			{children ? <div className="mt-3">{children}</div> : null}
		</div>
	);
}

export function HeroQuickStart() {
	return (
		<div className="flex flex-col gap-3">
			<p className="label-mono">Quick start</p>

			<StepCard title="Install Luminous">
				<InstallPicker />
			</StepCard>

			<StepCard
				title="Open Luminous"
				description="Open it and write one line."
			>
				<a href={site.web} target="_blank" rel="noopener noreferrer">
					Open in the browser
				</a>
			</StepCard>

			<StepCard
				title="Read the suggestion"
				description="It is waiting, with the reason beside it. You confirm before anything is saved."
			/>
		</div>
	);
}
