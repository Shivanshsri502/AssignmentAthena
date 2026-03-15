import { Routes, Route, Navigate } from 'react-router-dom'
import { ConfigProvider } from 'antd'
import { useAppSelector } from './store/hooks'
import { selectToken } from './store/slices/authSlice'
import Layout from './components/Layout'
import Login from './pages/Login'
import Register from './pages/Register'
import Dashboard from './pages/Dashboard'
import ProjectTasks from './pages/ProjectTasks'
import TaskDetailPage from './pages/TaskDetailPage'

function PrivateRoute({ children }) {
  const token = useAppSelector(selectToken)
  if (!token) return <Navigate to="/login" replace />
  return <>{children}</>
}

function PublicRoute({ children }) {
  const token = useAppSelector(selectToken)
  if (token) return <Navigate to="/" replace />
  return <>{children}</>
}

const theme = {
  token: {
    colorPrimary: '#0052cc',
    colorLink: '#0052cc',
    borderRadius: 4,
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  },
  components: {
    Layout: { siderBg: '#0747a6', triggerBg: '#0052cc' },
    Menu: { darkItemBg: '#0747a6', darkSubMenuItemBg: '#0a3882', darkItemSelectedBg: '#0052cc' },
  },
}

export default function App() {
  return (
    <ConfigProvider theme={theme}>
      <Routes>
        <Route path="/login" element={<PublicRoute><Login /></PublicRoute>} />
        <Route path="/register" element={<PublicRoute><Register /></PublicRoute>} />
        <Route path="/" element={<PrivateRoute><Layout /></PrivateRoute>}>
          <Route index element={<Dashboard />} />
          <Route path="projects/:projectId" element={<ProjectTasks />} />
          <Route path="projects/:projectId/tasks/:taskId" element={<TaskDetailPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ConfigProvider>
  )
}
