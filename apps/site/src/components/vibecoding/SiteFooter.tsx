export function SiteFooter() {
	return (
		<footer className="bg-background">
			<div className="mx-auto max-w-[1200px] px-6">
				<div className="border-t border-border-muted py-6 text-[13.2px] text-text-muted">
					<span>
						Copyright © 2026{" "}
						<a
							href="https://github.com/LuoMuLoyal"
							target="_blank"
							rel="noreferrer"
							className="text-text-default underline underline-offset-2 transition-colors hover:text-primary"
						>
							LuoMuLoyal
						</a>
						<span className="hidden sm:inline"> · MIT License</span>
					</span>
					<span className="block sm:hidden">MIT License</span>
				</div>
			</div>
		</footer>
	);
}
