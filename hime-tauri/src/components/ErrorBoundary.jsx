import React from 'react';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Hime render error:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="app-error-boundary">
          <h1>Hime hit a render error</h1>
          <p>The app stayed alive instead of showing a blank screen.</p>
          <pre>{String(this.state.error?.stack || this.state.error)}</pre>
          <button onClick={() => window.location.reload()}>Reload</button>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
