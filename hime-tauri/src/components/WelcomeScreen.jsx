function WelcomeScreen({ projectRoot, recentProjects, onOpenFolder, onOpenRecent, onOpenSettings, onOpenPalette }) {
  return (
    <div className="welcome-screen">
      <div className="welcome-card">
        <div className="welcome-kicker">Hime Native IDE</div>
        <h1>Welcome back</h1>
        <p>Open a project, jump to a recent workspace, or use the command palette to start working.</p>
        <div className="welcome-actions">
          <button onClick={onOpenFolder}>Open Folder...</button>
          <button onClick={() => onOpenPalette('mixed')}>Quick Open</button>
          <button onClick={onOpenSettings}>Settings</button>
        </div>
        <section className="welcome-section">
          <h2>Current project</h2>
          <div className="welcome-project">{projectRoot || 'No project selected'}</div>
        </section>
        <section className="welcome-section">
          <h2>Recent projects</h2>
          {recentProjects.length === 0 ? (
            <div className="empty-state compact">Recent projects will appear here after you open a folder.</div>
          ) : (
            <div className="recent-projects-list">
              {recentProjects.map(path => (
                <button key={path} onClick={() => onOpenRecent(path)} title={path}>{path}</button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default WelcomeScreen;
