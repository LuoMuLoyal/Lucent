import { site } from '@/lib/sites'

/**
 * Post-download thank-you dialog.
 *
 * Opened by `src/lib/install/downloadThanks.ts` when a visitor starts one of the
 * desktop downloads. It carries no analytics: it is the place to point a visitor
 * at the community and the repository while the file transfers.
 */
export function DownloadThanks() {
  return (
    <dialog
      className="download-thanks"
      data-download-thanks
      aria-labelledby="download-thanks-title"
    >
      <div className="download-thanks-head">
        <div>
          <h2 id="download-thanks-title">Thanks for downloading Luminous!</h2>
          <p className="download-thanks-note">While it's downloading, here are more useful things:</p>
        </div>
        <button
          type="button"
          className="download-thanks-close"
          data-download-thanks-close
          aria-label="Close"
        >
          <svg className="i" aria-hidden="true">
            <use href="#i-x" />
          </svg>
        </button>
        <a
          className="feature-card"
          href="https://thinkrail.ai/discord"
          target="_blank"
          rel="noopener noreferrer"
        >
          <h3>
            <svg className="i i-fill" aria-hidden="true">
              <use href="#i-discord" />
            </svg>{' '}
            Join our Discord
          </h3>
          <p>Chat with the community</p>
        </a>
      </div>
      <div className="feature-grid">
        <a
          className="feature-card"
          href={site.github}
          target="_blank"
          rel="noopener noreferrer"
        >
          <h3>
            <svg className="i i-fill" aria-hidden="true">
              <use href="#i-github" />
            </svg>{' '}
            View on GitHub
          </h3>
          <p>Star, report issues, contribute</p>
        </a>
      </div>
    </dialog>
  )
}
