// components/ErrorTab.js — Si una pestaña falla al dibujarse, se muestra un aviso con el motivo en vez de dejar la página en blanco.
import React from 'react';

export default class ErrorTab extends React.Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { try { console.error('Pestaña con error:', error); } catch { /* nada */ } }
  componentDidUpdate(prev) { if (prev.clave !== this.props.clave && this.state.error) this.setState({ error: null }); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="dash-card" role="alert" style={{ maxWidth: 560, margin: '40px auto', textAlign: 'center' }}>
        <div style={{ fontSize: 32 }}>⚠️</div>
        <h3 style={{ margin: '8px 0 4px' }}>Esta pestaña tuvo un problema</h3>
        <p style={{ color: '#64748b', fontSize: 14 }}>El resto del sistema sigue funcionando. Podés reintentar o cambiar de pestaña.</p>
        <p style={{ color: '#94a3b8', fontSize: 12, fontFamily: 'var(--font-mono)', wordBreak: 'break-word' }}>{String((this.state.error && this.state.error.message) || this.state.error)}</p>
        <button className="sim-btn pri" onClick={() => this.setState({ error: null })}>Reintentar</button>
      </div>
    );
  }
}
