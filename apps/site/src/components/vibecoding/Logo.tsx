import { withBase } from "@/lib/sites";

export function Logo({ className }: { className?: string }) {
	return (
		<span className={`inline-flex items-center gap-2.5 text-text-default ${className ?? ""}`}>
			<img src={withBase("/favicon.svg")} alt="" className="h-9 w-9" />
		</span>
	);
}
