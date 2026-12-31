import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles.css'

// 平台标记：CSS 根据平台做窗口布局适配（macOS 为原生红绿灯预留位置）
document.documentElement.classList.add(`platform-${window.api.platform}`)

const root = ReactDOM.createRoot(document.getElementById('root')!)
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
