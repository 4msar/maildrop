import { navigate } from "../lib/router";
import { GitHubIcon, MailIcon } from "./icons";

export function Header() {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/80 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/80">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4">
        <a
          href="/"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
            e.preventDefault();
            navigate("/");
          }}
          className="flex items-center gap-2 rounded-lg font-semibold tracking-tight"
        >
          <span className="grid size-8 place-items-center rounded-lg bg-brand-600 text-white shadow-sm">
            <MailIcon className="size-4.5" />
          </span>
          maildrop
        </a>
        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-slate-500 md:block dark:text-slate-400">
            Public, disposable inboxes. No signup.
          </span>
          <a
            href="https://github.com/4msar/maildrop"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Maildrop source code on GitHub"
            title="View source on GitHub"
            className="btn btn-secondary py-1.5 text-xs"
          >
            <GitHubIcon className="size-4" />
            GitHub
          </a>
        </div>
      </div>
    </header>
  );
}
