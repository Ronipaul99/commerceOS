type ShellPageProps = {
  title: string;
  description: string;
};

export function ShellPage({ title, description }: ShellPageProps) {
  return (
    <main className="ads-product ads-shell">
      <section aria-labelledby="app-title" className="ads-shell-panel">
        <h1 id="app-title">{title}</h1>
        <p>{description}</p>
      </section>
    </main>
  );
}
