import Link from "next/link";

type Current = "essay" | "attempt" | "skill" | undefined;

const LINKS: { href: string; label: string; key?: Current; external?: boolean }[] = [
  { href: "/essays/oracle-problem", label: "Essay 01", key: "essay" },
  { href: "/attempts/oracle-problem", label: "Attempt", key: "attempt" },
  { href: "/skills/eval-tutor", label: "Skill", key: "skill" },
  { href: "/#demo", label: "Demo" },
  { href: "https://github.com/asub927/evals-workshop", label: "GitHub", external: true },
];

export function SiteHeader({ current }: { current?: Current }) {
  return (
    <header className="topbar">
      <Link className="brand" href="/">
        evals-workshop
      </Link>
      <nav className="nav" aria-label="Primary">
        {LINKS.map((link) =>
          link.external ? (
            <a key={link.href} href={link.href} target="_blank" rel="noreferrer">
              {link.label}
            </a>
          ) : (
            <Link key={link.href} href={link.href} aria-current={link.key === current ? "page" : undefined}>
              {link.label}
            </Link>
          ),
        )}
      </nav>
    </header>
  );
}
