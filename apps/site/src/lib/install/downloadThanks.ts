import { desktopArtifactForUrl } from "./desktopArtifacts";

/**
 * Post-download thank-you dialog.
 *
 * A primary click on one of the five stable desktop download aliases opens the
 * dialog while the file continues to transfer; it never cancels the download.
 * The dialog carries no analytics and no survey — it points at the community
 * and the repository, and closes on its own button, Escape, or an outside click
 * (the native `<dialog>` behavior).
 */
export function initDownloadThanks(doc: Document = document): void {
	const dialog = doc.querySelector<HTMLDialogElement>("[data-download-thanks]");
	if (!dialog) return;
	if (dialog.dataset.downloadThanksReady === "true") return;
	dialog.dataset.downloadThanksReady = "true";

	dialog.querySelector("[data-download-thanks-close]")?.addEventListener("click", () => {
		dialog.close();
	});

	doc.addEventListener("click", (event) => {
		if (event.button !== 0) return;
		const target = event.target;
		if (!(target instanceof Element)) return;
		const anchor = target.closest("a[href]");
		if (anchor === null) return;
		const href = anchor.getAttribute("href");
		if (href === null || desktopArtifactForUrl(href) === undefined) return;
		if (dialog.open) return;
		dialog.showModal();
	});
}