import { Link, useNavigate } from 'react-router-dom'
import { Form, Input, Button, Typography, Card, Divider, message } from 'antd'
import { UserOutlined, LockOutlined } from '@ant-design/icons'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import { login, clearError, selectAuthLoading, selectAuthError } from '../store/slices/authSlice'

const { Title, Text } = Typography

export default function Login() {
  const [form] = Form.useForm()
  const dispatch = useAppDispatch()
  const navigate = useNavigate()
  const loading = useAppSelector(selectAuthLoading)
  const error = useAppSelector(selectAuthError)

  const onFinish = async (values) => {
    dispatch(clearError())
    const res = await dispatch(login({ email: values.email, password: values.password }))
    if (login.fulfilled.match(res)) {
      navigate('/')
    } else if (res.error) {
      message.error(res.error.message || 'Login failed')
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-brand">
        <Title level={4} className="auth-brand-title">athenahealth TaskBoard</Title>
        <Text type="secondary" className="auth-brand-sub">Sign in to your account</Text>
      </div>

      <Card className="auth-card">
        <Form form={form} onFinish={onFinish} layout="vertical" size="large" requiredMark={false}>
          <Form.Item name="email" label="Email" rules={[{ required: true, type: 'email', message: 'Enter a valid email' }]}>
            <Input prefix={<UserOutlined />} placeholder="you@example.com" autoComplete="email" />
          </Form.Item>
          <Form.Item name="password" label="Password" rules={[{ required: true, message: 'Password is required' }]} style={{ marginBottom: error ? 8 : 20 }}>
            <Input.Password prefix={<LockOutlined />} placeholder="Password" autoComplete="current-password" />
          </Form.Item>
          {error && <div className="auth-error">{error}</div>}
          <Button type="primary" htmlType="submit" block loading={loading}>Sign in</Button>
        </Form>
        <Divider />
        <div className="auth-footer">
          Don't have an account? <Link to="/register">Create one</Link>
        </div>
      </Card>
    </div>
  )
}
