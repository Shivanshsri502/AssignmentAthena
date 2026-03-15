/**
 * ProjectTasks.jsx — Project board with task list + member management.
 *
 * Two tabs:
 *   Tasks   — paginated server-side table. Clicking a task title navigates
 *             to /projects/:projectId/tasks/:taskId (TaskDetailPage)
 *   Members — add / remove project members
 *
 * Filtering is server-side: changing a filter dispatches fetchTasks with
 * the new params, which calls the backend with ?status=...&priority=...
 */
import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  Button, Typography, Tag, Select, Space, Tabs, Table, Modal, Form,
  Input, Popconfirm, Empty, Spin, message, Avatar, Row, Col, Card, Breadcrumb,
} from 'antd'
import { PlusOutlined, TeamOutlined, UserOutlined, UserAddOutlined, DeleteOutlined } from '@ant-design/icons'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import { fetchTasks, createTask, deleteTask, clearTasks } from '../store/slices/tasksSlice'
import { fetchProjects, fetchMembers, addMember, removeMember } from '../store/slices/projectsSlice'
import { selectUser, selectUsers } from '../store/slices/authSlice'

const { Title, Text } = Typography

const STATUS_LABELS  = { TODO: 'To Do', IN_PROGRESS: 'In Progress', IN_REVIEW: 'In Review', DONE: 'Done' }
const STATUS_COLOR   = { TODO: 'default', IN_PROGRESS: 'processing', IN_REVIEW: 'warning', DONE: 'success' }
const PRIORITY_COLOR = { LOW: '#00875a', MEDIUM: '#ff8b00', HIGH: '#ff5630', CRITICAL: '#bf2600' }
const PRIORITY_BG    = { LOW: '#e3fcef', MEDIUM: '#fff8e6', HIGH: '#ffebe6', CRITICAL: '#ffebe6' }

const formatDate = (d) =>
  d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—'

const buildKey = (name) =>
  name ? name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'TASK' : 'TASK'

export default function ProjectTasks() {
  const { projectId } = useParams()
  const navigate      = useNavigate()
  const dispatch      = useAppDispatch()

  // ── Redux state ─────────────────────────────────────────────────────────────
  const tasks       = useAppSelector((s) => s.tasks.items)
  const pagination  = useAppSelector((s) => s.tasks.pagination)
  const loading     = useAppSelector((s) => s.tasks.loading)
  const projects    = useAppSelector((s) => s.projects.items)
  const members     = useAppSelector((s) => s.projects.members)
  const currentUser = useAppSelector(selectUser)
  const allUsers    = useAppSelector(selectUsers)

  // ── Derived ─────────────────────────────────────────────────────────────────
  const project    = projects.find((p) => p.id === Number(projectId))
  const isOwner    = project?.createdById === currentUser?.id
  const projectKey = buildKey(project?.name)
  const memberUsers = members.map((m) => allUsers.find((u) => u.id === m.userId)).filter(Boolean)
  const nonMembers  = allUsers.filter((u) => !members.some((m) => m.userId === u.id))

  // ── Local UI state ───────────────────────────────────────────────────────────
  const [activeTab,      setActiveTab]      = useState('tasks')
  const [statusFilter,   setStatusFilter]   = useState(null)
  const [priorityFilter, setPriorityFilter] = useState(null)

  const [taskModal,  setTaskModal]  = useState(false)
  const [taskForm]                  = Form.useForm()

  const [memberModal,       setMemberModal]       = useState(false)
  const [selectedNewMember, setSelectedNewMember] = useState(null)

  // ── Initial data load ────────────────────────────────────────────────────────
  useEffect(() => {
    if (!projects.length) dispatch(fetchProjects())
    dispatch(fetchTasks({ projectId, page: 0 }))
    dispatch(fetchMembers(Number(projectId)))
    return () => { dispatch(clearTasks()) }
  }, [projectId, dispatch])

  // ── Server-side filter: re-fetch when filters change ─────────────────────────
  const handleStatusFilter = (val) => {
    setStatusFilter(val)
    dispatch(fetchTasks({ projectId, status: val, priority: priorityFilter, page: 0 }))
  }
  const handlePriorityFilter = (val) => {
    setPriorityFilter(val)
    dispatch(fetchTasks({ projectId, status: statusFilter, priority: val, page: 0 }))
  }

  // ── Table pagination change ───────────────────────────────────────────────────
  const handleTablePageChange = (page) => {
    // Ant Design Table uses 1-indexed pages; backend uses 0-indexed
    dispatch(fetchTasks({ projectId, status: statusFilter, priority: priorityFilter, page: page - 1 }))
  }

  // ── Create task ──────────────────────────────────────────────────────────────
  const handleCreateTask = async () => {
    try {
      const values = await taskForm.validateFields()
      await dispatch(createTask({ projectId: Number(projectId), ...values })).unwrap()
      message.success('Task created')
      setTaskModal(false)
      taskForm.resetFields()
    } catch (err) {
      if (err?.message) message.error(err.message)
    }
  }

  // ── Delete task ──────────────────────────────────────────────────────────────
  const handleDeleteTask = async (id) => {
    try {
      await dispatch(deleteTask(id)).unwrap()
      message.success('Task deleted')
    } catch (err) {
      message.error(err?.message || 'Delete failed')
    }
  }

  // ── Members ──────────────────────────────────────────────────────────────────
  const handleAddMember = async () => {
    if (!selectedNewMember) return
    try {
      await dispatch(addMember({ projectId: Number(projectId), userId: selectedNewMember })).unwrap()
      message.success('Member added')
      setMemberModal(false)
      setSelectedNewMember(null)
    } catch (err) {
      message.error(err?.message || 'Failed to add member')
    }
  }

  const handleRemoveMember = async (userId) => {
    try {
      await dispatch(removeMember({ projectId: Number(projectId), userId })).unwrap()
      message.success('Member removed')
    } catch (err) {
      message.error(err?.message || 'Failed to remove member')
    }
  }

  // ── Table columns ─────────────────────────────────────────────────────────────
  const taskColumns = [
    {
      title: 'Key',
      width: 80,
      render: (_, t) => (
        <Text style={{ color: '#0052cc', fontWeight: 600, fontSize: 12 }}>
          {projectKey}-{t.id}
        </Text>
      ),
    },
    {
      title: 'Title',
      dataIndex: 'title',
      render: (text, t) => (
        // Clicking the title navigates to the dedicated task detail page
        <Button
          type="link"
          onClick={() => navigate(`/projects/${projectId}/tasks/${t.id}`)}
          style={{
            padding: 0, height: 'auto', textAlign: 'left',
            fontWeight: 500, fontSize: 13, color: '#172b4d',
            maxWidth: 340, whiteSpace: 'normal', lineHeight: '1.4',
          }}
        >
          {text}
        </Button>
      ),
    },
    {
      title: 'Status',
      dataIndex: 'status',
      width: 120,
      render: (s) => (
        <Tag color={STATUS_COLOR[s]} style={{ borderRadius: 10, fontWeight: 600, fontSize: 11 }}>
          {STATUS_LABELS[s] || s}
        </Tag>
      ),
    },
    {
      title: 'Priority',
      dataIndex: 'priority',
      width: 100,
      render: (p) => (
        <Tag style={{
          borderRadius: 10, fontWeight: 600, fontSize: 11, border: 'none',
          background: PRIORITY_BG[p], color: PRIORITY_COLOR[p],
        }}>
          {p}
        </Tag>
      ),
    },
    {
      title: 'Assignee',
      dataIndex: 'assigneeId',
      width: 140,
      render: (id) => {
        const u = allUsers.find((u) => u.id === id)
        return u ? (
          <Space size={6}>
            <Avatar size={22} icon={<UserOutlined />} style={{ background: '#0052cc', fontSize: 11 }}>
              {u.name?.charAt(0)}
            </Avatar>
            <Text style={{ fontSize: 12 }}>{u.name}</Text>
          </Space>
        ) : <Text type="secondary" style={{ fontSize: 12 }}>Unassigned</Text>
      },
    },
    {
      title: 'Created',
      dataIndex: 'createdAt',
      width: 100,
      render: (d) => <Text type="secondary" style={{ fontSize: 11 }}>{formatDate(d)}</Text>,
    },
    {
      title: '',
      width: 50,
      render: (_, t) => (
        <Popconfirm title="Delete this task?" okText="Delete" okType="danger" onConfirm={() => handleDeleteTask(t.id)}>
          <Button type="text" icon={<DeleteOutlined />} size="small" danger />
        </Popconfirm>
      ),
    },
  ]

  // ── Render ────────────────────────────────────────────────────────────────────
  return (
    <div style={{ padding: '0 0 32px', height: '100%', display: 'flex', flexDirection: 'column' }}>

      {/* Header */}
      <div style={{ background: '#fff', borderBottom: '1px solid #dfe1e6', padding: '16px 28px' }}>
        <Breadcrumb
          style={{ marginBottom: 10 }}
          items={[
            { title: <Button type="link" onClick={() => navigate('/')} style={{ padding: 0, height: 'auto', fontSize: 12 }}>Projects</Button> },
            { title: <Text style={{ fontSize: 12 }}>{project?.name || `Project ${projectId}`}</Text> },
          ]}
        />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Title level={4} style={{ margin: 0, color: '#172b4d' }}>
            {project?.name || `Project ${projectId}`}
          </Title>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => { taskForm.resetFields(); setTaskModal(true) }}>
            Create task
          </Button>
        </div>
        {project?.description && (
          <Text type="secondary" style={{ fontSize: 13, marginTop: 4, display: 'block' }}>
            {project.description}
          </Text>
        )}
      </div>

      {/* Tabs */}
      <div style={{ padding: '0 28px', background: '#fff', borderBottom: '1px solid #dfe1e6' }}>
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          size="small"
          style={{ marginBottom: 0 }}
          items={[
            { key: 'tasks',   label: `Tasks (${pagination.totalElements})` },
            { key: 'members', label: <Space><TeamOutlined /> Members ({members.length})</Space> },
          ]}
        />
      </div>

      {/* Tab content */}
      <div style={{ flex: 1, padding: '20px 28px', overflow: 'auto', minHeight: 0 }}>

        {/* ── Tasks tab ──────────────────────────────────────────────────────── */}
        {activeTab === 'tasks' && (
          <div>
            {/* Server-side filters */}
            <Space style={{ marginBottom: 16, flexWrap: 'wrap' }}>
              <Select
                allowClear placeholder="Filter by Status" style={{ width: 160 }}
                value={statusFilter} onChange={handleStatusFilter}
                options={Object.entries(STATUS_LABELS).map(([k, v]) => ({ value: k, label: v }))}
              />
              <Select
                allowClear placeholder="Filter by Priority" style={{ width: 160 }}
                value={priorityFilter} onChange={handlePriorityFilter}
                options={['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((v) => ({ value: v, label: v }))}
              />
            </Space>

            {loading ? (
              <div style={{ textAlign: 'center', padding: 60 }}><Spin size="large" /></div>
            ) : (
              <Table
                dataSource={tasks}
                columns={taskColumns}
                rowKey="id"
                size="small"
                style={{ background: '#fff', borderRadius: 8, boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}
                locale={{ emptyText: <Empty description="No tasks yet. Create one!" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
                pagination={{
                  current:   pagination.page + 1,  // convert 0-indexed → 1-indexed for Ant Design
                  pageSize:  pagination.size,
                  total:     pagination.totalElements,
                  onChange:  handleTablePageChange,
                  showSizeChanger: false,
                  showTotal: (total) => `${total} tasks`,
                }}
              />
            )}
          </div>
        )}

        {/* ── Members tab ────────────────────────────────────────────────────── */}
        {activeTab === 'members' && (
          <div>
            {isOwner && (
              <div style={{ marginBottom: 16, textAlign: 'right' }}>
                <Button type="primary" icon={<UserAddOutlined />} onClick={() => setMemberModal(true)}>
                  Add member
                </Button>
              </div>
            )}
            {members.length === 0 ? (
              <Empty description="No members yet" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <Row gutter={[12, 12]}>
                {members.map((m) => {
                  const u = allUsers.find((u) => u.id === m.userId)
                  if (!u) return null
                  return (
                    <Col key={m.userId} xs={24} sm={12} md={8}>
                      <Card size="small" style={{ borderRadius: 8, border: '1px solid #dfe1e6' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          <Avatar size={38} icon={<UserOutlined />} style={{ background: '#0052cc', flexShrink: 0 }}>
                            {u.name?.charAt(0)?.toUpperCase()}
                          </Avatar>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <Text strong style={{ fontSize: 13, display: 'block' }}>{u.name}</Text>
                            <Text type="secondary" style={{ fontSize: 11 }}>{u.email}</Text>
                          </div>
                          <Space>
                            <Tag color={m.role === 'OWNER' ? 'blue' : 'default'} style={{ borderRadius: 10, fontSize: 11 }}>
                              {m.role}
                            </Tag>
                            {isOwner && m.role !== 'OWNER' && (
                              <Popconfirm title={`Remove ${u.name}?`} okText="Remove" okType="danger" onConfirm={() => handleRemoveMember(m.userId)}>
                                <Button type="text" icon={<DeleteOutlined />} size="small" danger />
                              </Popconfirm>
                            )}
                          </Space>
                        </div>
                      </Card>
                    </Col>
                  )
                })}
              </Row>
            )}
          </div>
        )}
      </div>

      {/* Create task modal */}
      <Modal
        title="Create task"
        open={taskModal}
        onOk={handleCreateTask}
        onCancel={() => setTaskModal(false)}
        okText="Create"
        width={520}
        destroyOnClose
      >
        <Form form={taskForm} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item name="title" label="Title" rules={[{ required: true, message: 'Title is required' }]}>
            <Input placeholder="Task title" maxLength={300} />
          </Form.Item>
          <Form.Item name="description" label="Description">
            <Input.TextArea rows={3} placeholder="Describe the task…" maxLength={2000} />
          </Form.Item>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="status" label="Status" initialValue="TODO">
                <Select options={Object.entries(STATUS_LABELS).map(([k, v]) => ({ value: k, label: v }))} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="priority" label="Priority" initialValue="MEDIUM">
                <Select options={['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((v) => ({ value: v, label: v }))} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="assigneeId" label="Assignee">
            <Select allowClear placeholder="Unassigned"
              options={memberUsers.map((u) => ({ value: u.id, label: u.name }))} />
          </Form.Item>
        </Form>
      </Modal>

      {/* Add member modal */}
      <Modal
        title="Add member"
        open={memberModal}
        onOk={handleAddMember}
        onCancel={() => { setMemberModal(false); setSelectedNewMember(null) }}
        okText="Add"
        width={400}
        destroyOnClose
      >
        <Select
          showSearch
          placeholder="Search user by name…"
          style={{ width: '100%', marginTop: 16 }}
          value={selectedNewMember}
          onChange={setSelectedNewMember}
          filterOption={(input, opt) => (opt?.label ?? '').toLowerCase().includes(input.toLowerCase())}
          options={nonMembers.map((u) => ({ value: u.id, label: u.name }))}
          notFoundContent="No users to add"
        />
      </Modal>
    </div>
  )
}
