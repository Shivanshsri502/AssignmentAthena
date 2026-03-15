import React from 'react'
import ReactDOM from 'react-dom/client'
import { Provider } from 'react-redux'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { store } from './store'
import './index.css'

// Grabs the <div id="root"> from index.html and tells React to manage everything inside it.
ReactDOM.createRoot(document.getElementById('root')).render(
  // StrictMode runs components twice in development to catch bugs
  <React.StrictMode>
    {/* Provider wraps the whole app, giving every component access to the Redux store */}
    <Provider store={store}>
      {/* BrowserRouter turns on React Router for URL navigation without page reloads */}
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </Provider>
  </React.StrictMode>,
)
