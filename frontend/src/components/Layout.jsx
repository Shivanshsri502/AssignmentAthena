import { useState, useEffect } from 'react'
import { Outlet, useNavigate, useLocation } from 'react-router-dom'
import { Layout as AntLayout, Menu, Avatar, Dropdown, Typography, Space, Button } from 'antd'
import { ProjectOutlined, LogoutOutlined, UserOutlined, HomeOutlined, MenuFoldOutlined, MenuUnfoldOutlined } from '@ant-design/icons'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import { logout, fetchUsers, selectUser } from '../store/slices/authSlice'
import { fetchProjects } from '../store/slices/projectsSlice'

const { Sider, Header, Content } = AntLayout
const { Text } = Typography

export default function AppLayout() {
  const dispatch = useAppDispatch()
  const navigate = useNavigate()
  const location = useLocation()
  const user = useAppSelector(selectUser)
  const [collapsed, setCollapsed] = useState(false)

  useEffect(() => {
    dispatch(fetchUsers())
    dispatch(fetchProjects())
  }, [dispatch])

  const handleLogout = () => {
    dispatch(logout())
    navigate('/login')
  }

  const selectedKey = location.pathname === '/' ? 'home' : 'projects'

  const userMenuItems = [
    { key: 'profile', label: <Space direction="vertical" size={0}><Text strong>{user?.name}</Text><Text type="secondary" style={{ fontSize: 12 }}>{user?.email}</Text></Space>, disabled: true },
    { type: 'divider' },
    { key: 'logout', label: 'Sign out', icon: <LogoutOutlined />, danger: true, onClick: handleLogout },
  ]

  return (
    <AntLayout className="app-layout">
      <Sider collapsible collapsed={collapsed} onCollapse={setCollapsed} theme="dark" width={220} collapsedWidth={64} className="app-sider" trigger={null}>
        <div className="app-sider-brand">
          {!collapsed && <Text strong className="app-sider-brand-text">athenahealth</Text>}
        </div>
        <Menu theme="dark" mode="inline" selectedKeys={[selectedKey]} className="app-sider-menu" items={[
          { key: 'home', icon: <HomeOutlined />, label: 'Dashboard', onClick: () => navigate('/') },
          { key: 'projects', icon: <ProjectOutlined />, label: 'Projects', onClick: () => navigate('/') },
        ]} />
      </Sider>

      <AntLayout className="app-main" style={{ marginLeft: collapsed ? 64 : 220 }}>
        <Header className="app-header">
          <Button type="text" icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />} onClick={() => setCollapsed(!collapsed)} className="app-header-menu-btn" />
          <Dropdown menu={{ items: userMenuItems }} placement="bottomRight">
            <Space className="app-header-user">
              <Avatar size={32} icon={<UserOutlined />} />
              <Text className="app-header-user-name">{user?.name}</Text>
            </Space>
          </Dropdown>
        </Header>
        <Content className="app-content">
          <Outlet />
        </Content>
      </AntLayout>
    </AntLayout>
  )
}
