function ProblemsPanel({ problems, onOpenProblem }) {
  return (
    <div className="side-panel-content">
      <h3>PROBLEMS <span>{problems.length}</span></h3>
      <div className="panel-list">
        {problems.length === 0 && <div className="panel-empty">No diagnostics yet</div>}
        {problems.map((problem, index) => (
          <div key={`${problem.uri}:${index}`} className="panel-item" onClick={() => onOpenProblem(problem)}>
            <strong>{problem.severity} · {problem.path}:{problem.line}</strong>
            <span>{problem.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default ProblemsPanel;
