const modules = [
  {
    title: "Incident response",
    description:
      "A starting point for reporting and coordinating public-safety incidents.",
  },
  {
    title: "Crowd operations",
    description:
      "A future workspace for procession routes, immersion schedules, and clashes.",
  },
  {
    title: "Emergency access",
    description:
      "A future workspace for hospitals, response teams, and ambulance routing.",
  },
];

function App() {
  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <header className="site-header">
        <a className="brand" href="/" aria-label="Shivamogga Event Safety home">
          <span className="brand-mark" aria-hidden="true">
            SE
          </span>
          <span>Shivamogga Event Safety</span>
        </a>
        <nav aria-label="Main navigation">
          <a href="#modules">Platform modules</a>
          <a href="http://localhost:8000/docs">API documentation</a>
        </nav>
      </header>

      <main id="main-content" tabIndex="-1">
        <section className="intro" aria-labelledby="page-title">
          <p className="eyebrow">LOCAL DEVELOPMENT STARTER</p>
          <h1 id="page-title">Event operations overview</h1>
          <p className="intro-copy">
            A shared starting point for coordinating safer public events in
            Shivamogga.
          </p>
          <p className="environment-status">
            <span className="status-indicator" aria-hidden="true" />
            Development scaffold
          </p>
        </section>

        <section id="modules" className="module-section" aria-labelledby="modules-title">
          <div className="section-heading">
            <div>
              <p className="eyebrow">WORKSPACES</p>
              <h2 id="modules-title">Platform modules</h2>
            </div>
            <p className="section-note">
              These areas are placeholders for the next development steps.
            </p>
          </div>
          <div className="module-grid">
            {modules.map((module) => (
              <article className="module-card" key={module.title}>
                <h3>{module.title}</h3>
                <p>{module.description}</p>
                <span className="module-status">Coming in a later step</span>
              </article>
            ))}
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <p>
          Local starter only. Do not use this scaffold for live incident
          response.
        </p>
        <a href="http://localhost:8000/ready">Check API readiness</a>
      </footer>
    </>
  );
}

export default App;
