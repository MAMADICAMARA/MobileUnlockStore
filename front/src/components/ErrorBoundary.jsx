// Une page qui plante affiche ce message à sa place ; le menu et les autres pages restent utilisables.
import { Component } from 'react';

class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  // resetKey change (autre page ouverte) : on réessaie d'afficher, sans remonter ce qui fonctionne.
  componentDidUpdate(previous) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  componentDidCatch(error, info) {
    console.error('Page en erreur :', error, info?.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="flex min-h-[50vh] flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">Cette page n'a pas pu s'afficher</h1>
        <p className="max-w-md text-sm text-gray-600 dark:text-gray-300">
          Rechargez-la. Si le problème continue, contactez le support en indiquant l'adresse de la page.
        </p>
        <button type="button" onClick={() => window.location.reload()}
          className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700">
          Recharger la page
        </button>
      </div>
    );
  }
}

export default ErrorBoundary;
