import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './index.css'

class Boundary extends React.Component<{ children: React.ReactNode }, { err: boolean }> {
  state = { err: false }
  static getDerivedStateFromError() { return { err: true } }
  render() {
    if (!this.state.err) return this.props.children
    return (
      <div className="p-8 text-center">
        <h1 className="text-xl font-bold">Something went wrong</h1>
        <p className="my-3 text-sm text-slate-600">Please reload the page.</p>
        <button className="btn" onClick={() => location.reload()}>Reload</button>
      </div>
    )
  }
}
ReactDOM.createRoot(document.getElementById('root')!).render(<Boundary><BrowserRouter><App /></BrowserRouter></Boundary>)
