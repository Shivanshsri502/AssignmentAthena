import { Link, useNavigate } from 'react-router-dom'
import { Form, Input, Button, Typography, Card, Divider, message } from 'antd'
import { UserOutlined, MailOutlined, LockOutlined } from '@ant-design/icons'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import { register, clearError, selectAuthLoading, selectAuthError } from '../store/slices/authSlice'

const { Title, Text } = Typography

export default function Register() {
  const [form] = Form.useForm()
  const dispatch = useAppDispatch()
  const navigate = useNavigate()
  const loading = useAppSelector(selectAuthLoading)
  const error = useAppSelector(selectAuthError)

  const onFinish = async (values) => {
    dispatch(clearError())
    const res = await dispatch(register({ name: values.name, email: values.email, password: values.password }))
    if (register.fulfilled.match(res)) {
      message.success('Account created! Welcome.')
      navigate('/')
    } else if (res.error) {
      message.error(res.error.message || 'Registration failed')
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-brand">
        <Title level={4} className="auth-brand-title">athenahealth TaskBoard</Title>
        <Text type="secondary" className="auth-brand-sub">Create your free account</Text>
      </div>

      <Card className="auth-card">
        <Form form={form} onFinish={onFinish} layout="vertical" size="large" requiredMark={false}>
          <Form.Item name="name" label="Full name" rules={[{ required: true, min: 2, message: 'At least 2 characters' }]}>
            <Input prefix={<UserOutlined />} placeholder="Jane Doe" autoComplete="name" />
          </Form.Item>
          <Form.Item name="email" label="Email" rules={[{ required: true, type: 'email', message: 'Enter a valid email' }]}>
            <Input prefix={<MailOutlined />} placeholder="you@example.com" autoComplete="email" />
          </Form.Item>
          <Form.Item name="password" label="Password" rules={[{ required: true, min: 6, message: 'At least 6 characters' }]} style={{ marginBottom: error ? 8 : 20 }}>
            <Input.Password prefix={<LockOutlined />} placeholder="Min. 6 characters" autoComplete="new-password" />
          </Form.Item>
          {error && <div className="auth-error">{error}</div>}
          <Button type="primary" htmlType="submit" block loading={loading}>Create account</Button>
        </Form>
        <Divider />
        <div className="auth-footer">
          Already have an account? <Link to="/login">Sign in</Link>
        </div>
      </Card>
    </div>
  )
}
