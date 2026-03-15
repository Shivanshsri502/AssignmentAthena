/**
 * TaskDetailPage.jsx
 *
 * Full-page Jira-style task ticket. Accessed via:
 *   /projects/:projectId/tasks/:taskId
 *
 * Data loading strategy — LOCAL STATE (not Redux):
 *   This page owns three independent data sets:
 *     1. task      — fetched once on mount via GET /api/tasks/:taskId
 *     2. comments  — fetched on mount + on page change via paginated endpoint
 *     3. auditLog  — fetched once on mount via GET /api/tasks/:taskId/audit
 *
 *   Why local state instead of Redux?
 *     Only this component ever reads this data.
 *     Adding three more thunks + state fields + cleanup to tasksSlice
 *     would add complexity for zero benefit.
 *     useState + useEffect is the right tool when data is component-local.
 */
import { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  Breadcrumb, Button, Typography, Tag, Select, Space, Divider,
  Spin, Empty, Avatar, Pagination, Timeline, message, Popconfirm,
  Form, Input, Row, Col, Modal,
} from 'antd'
import {
  ArrowLeftOutlined, UserOutlined, SendOutlined, DeleteOutlined,
  EditOutlined, HistoryOutlined, MessageOutlined,
} from '@ant-design/icons'
import { useAppSelector } from '../store/hooks'
import { selectUser, selectUsers } from '../store/slices/authSlice'
import { tasksApi } from '../api/tasksApi'
import { projectsApi } from '../api/projectsApi'

const { Title, Text, Paragraph } = Typography
const { TextArea } = Input

// ── Constants ──────────────────────────────────────────────────────────────────
const STATUS_LABELS = { TODO: 'To Do', IN_PROGRESS: 'In Progress', IN_REVIEW: 'In Review', DONE: 'Done' }
const STATUS_COLOR  = { TODO: 'default', IN_PROGRESS: 'processing', IN_REVIEW: 'warning', DONE: 'success' }
const PRIORITY_COLOR = { LOW: '#00875a', MEDIUM: '#ff8b00', HIGH: '#ff5630', CRITICAL: '#bf2600' }
const PRIORITY_BG    = { LOW: '#e3fcef', MEDIUM: '#fff8e6', HIGH: '#ffebe6', CRITICAL: '#ffebe6' }

const formatDate = (d) =>
  d ? new Date(d).toLocaleString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  }) : '—'

const COMMENT_PAGE_SIZE = 10

// ── Component ─────────────────────────────────────────────────────────────────
export default function TaskDetailPage() {
  const { projectId, taskId } = useParams()
  const navigate = useNavigate()

  // Read current user + all users from Redux (auth slice)
  const currentUser = useAppSelector(selectUser)
  const allUsers    = useAppSelector(selectUsers)

  // ── Local state ─────────────────────────────────────────────────────────────
  const [task,         setTask]         = useState(null)
  const [taskLoading,  setTaskLoading]  = useState(true)

  const [comments,     setComments]     = useState([])
  const [commentPage,  setCommentPage]  = useState(1)       // 1-indexed for Ant Design Pagination
  const [commentTotal, setCommentTotal] = useState(0)
  const [commentLoading, setCommentLoading] = useState(false)

  const [auditLog,     setAuditLog]     = useState([])

  const [commentText,  setCommentText]  = useState('')
  const [submitting,   setSubmitting]   = useState(false)

  const [activeTab,    setActiveTab]    = useState('comments')  // 'comments' | 'history'

  const [members,      setMembers]      = useState([])

  // Edit task modal
  const [editOpen,  setEditOpen]  = useState(false)
  const [editForm]                = Form.useForm()

  // ── Data fetching ────────────────────────────────────────────────────────────

  /** Load the task metadata once on mount */
  useEffect(() => {
    setTaskLoading(true)
    tasksApi.get(taskId)
      .then(setTask)
      .catch((err) => message.error(err.message || 'Failed to load task'))
      .finally(() => setTaskLoading(false))

    // Load audit log once
    tasksApi.getAuditLog(taskId)
      .then(setAuditLog)
      .catch(() => {}) // audit is non-critical

    // Load project members for assignee picker
    projectsApi.listMembers(Number(projectId))
      .then(setMembers)
      .catch(() => {})
  }, [taskId, projectId])

  /**
   * Load one page of comments.
   * useCallback ensures the function reference is stable so it can be called
   * both from useEffect (on mount) and from the Pagination onChange handler.
   *
   * commentPage is 1-indexed (Ant Design) → convert to 0-indexed for the API.
   */
  const loadComments = useCallback((page) => {
    setCommentLoading(true)
    tasksApi.listComments(taskId, page - 1, COMMENT_PAGE_SIZE)
      .then((pageData) => {
        setComments(pageData.content)
        setCommentTotal(pageData.totalElements)
      })
      .catch((err) => message.error(err.message || 'Failed to load comments'))
      .finally(() => setCommentLoading(false))
  }, [taskId])

  // Load first page of comments on mount
  useEffect(() => {
    loadComments(1)
  }, [loadComments])

  // ── Handlers ─────────────────────────────────────────────────────────────────

  const handleCommentPageChange = (page) => {
    setCommentPage(page)
    loadComments(page)
  }

  const handleAddComment = async () => {
    if (!commentText.trim()) return
    setSubmitting(true)
    try {
      await tasksApi.addComment(taskId, commentText.trim())
      setCommentText('')
      // Reload the first page so the new comment appears at the top
      setCommentPage(1)
      loadComments(1)
      message.success('Comment added')
    } catch (err) {
      message.error(err.message || 'Failed to post comment')
    } finally {
      setSubmitting(false)
    }
  }

  const handleStatusChange = async (newStatus) => {
    try {
      const updated = await tasksApi.update(taskId, { status: newStatus })
      setTask(updated)
    } catch (err) {
      message.error(err.message || 'Update failed')
    }
  }

  const handleAssigneeChange = async (value) => {
    try {
      const fields = value === 'unassign' ? { unassign: true } : { assigneeId: value }
      const updated = await tasksApi.update(taskId, fields)
      setTask(updated)
      // Reload audit log since assignment changed
      tasksApi.getAuditLog(taskId).then(setAuditLog).catch(() => {})
    } catch (err) {
      message.error(err.message || 'Update failed')
    }
  }

  const handleEditSubmit = async () => {
    try {
      const values = await editForm.validateFields()
      const updated = await tasksApi.update(taskId, values)
      setTask(updated)
      setEditOpen(false)
      message.success('Task updated')
    } catch (err) {
      if (err?.message) message.error(err.message)
    }
  }

  const handleDelete = async () => {
    try {
      await tasksApi.delete(taskId)
      message.success('Task deleted')
      navigate(`/projects/${projectId}`)
    } catch (err) {
      message.error(err.message || 'Delete failed')
    }
  }

  // ── Derived ──────────────────────────────────────────────────────────────────
  const memberUsers = members
    .map((m) => allUsers.find((u) => u.id === m.userId))
    .filter(Boolean)

  const assignee = task ? allUsers.find((u) => u.id === task.assigneeId) : null
  const creator  = task ? allUsers.find((u) => u.id === task.createdById) : null

  // ── Render ───────────────────────────────────────────────────────────────────
  if (taskLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: 80 }}>
        <Spin size="large" />
      </div>
    )
  }

  if (!task) return null

  return (
    <div style={{ padding: '0 0 48px', minHeight: '100%', background: '#f4f5f7' }}>

      {/* ── Header ──────────────────────────────────────────────────────────── */}
      <div style={{ background: '#fff', borderBottom: '1px solid #dfe1e6', padding: '14px 28px' }}>
        <Breadcrumb
          style={{ marginBottom: 10 }}
          items={[
            { title: <Button type="link" onClick={() => navigate('/')} style={{ padding: 0, height: 'auto', fontSize: 12 }}>Projects</Button> },
            { title: <Button type="link" onClick={() => navigate(`/projects/${projectId}`)} style={{ padding: 0, height: 'auto', fontSize: 12 }}>Board</Button> },
            { title: <Text style={{ fontSize: 12 }}>{task.title}</Text> },
          ]}
        />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Button
            icon={<ArrowLeftOutlined />}
            onClick={() => navigate(`/projects/${projectId}`)}
            size="small"
          >
            Back to board
          </Button>
          <Space>
            <Button icon={<EditOutlined />} size="small" onClick={() => {
              editForm.setFieldsValue({
                title:       task.title,
                description: task.description || '',
                status:      task.status,
                priority:    task.priority,
              })
              setEditOpen(true)
            }}>
              Edit
            </Button>
            <Popconfirm title="Delete this task?" okText="Delete" okType="danger" onConfirm={handleDelete}>
              <Button danger icon={<DeleteOutlined />} size="small">Delete</Button>
            </Popconfirm>
          </Space>
        </div>
      </div>

      {/* ── Main Content ─────────────────────────────────────────────────────── */}
      <div style={{ maxWidth: 900, margin: '24px auto', padding: '0 24px' }}>

        {/* Task title + badges */}
        <div style={{ background: '#fff', borderRadius: 8, padding: '24px 28px', marginBottom: 20, boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}>
          <Title level={4} style={{ color: '#172b4d', marginBottom: 12, marginTop: 0 }}>
            {task.title}
          </Title>
          <Space wrap style={{ marginBottom: 16 }}>
            <Tag color={STATUS_COLOR[task.status]} style={{ borderRadius: 10, fontWeight: 600 }}>
              {STATUS_LABELS[task.status]}
            </Tag>
            <Tag style={{
              borderRadius: 10, fontWeight: 600, border: 'none',
              background: PRIORITY_BG[task.priority],
              color: PRIORITY_COLOR[task.priority],
            }}>
              {task.priority}
            </Tag>
          </Space>

          {task.description && (
            <Paragraph style={{ color: '#172b4d', fontSize: 14, whiteSpace: 'pre-wrap', marginBottom: 0 }}>
              {task.description}
            </Paragraph>
          )}
        </div>

        {/* Details grid */}
        <div style={{ background: '#fff', borderRadius: 8, padding: '20px 28px', marginBottom: 20, boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}>
          <Text strong style={{ fontSize: 12, color: '#5e6c84', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Details</Text>
          <Divider style={{ margin: '12px 0' }} />
          <Row gutter={[24, 16]}>
            <Col xs={24} sm={12}>
              <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 6, textTransform: 'uppercase', fontWeight: 600 }}>Status</Text>
              <Select
                value={task.status}
                onChange={handleStatusChange}
                style={{ width: '100%' }}
                size="small"
                options={Object.entries(STATUS_LABELS).map(([k, v]) => ({ value: k, label: v }))}
              />
            </Col>
            <Col xs={24} sm={12}>
              <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 6, textTransform: 'uppercase', fontWeight: 600 }}>Assignee</Text>
              <Select
                value={task.assigneeId || undefined}
                onChange={handleAssigneeChange}
                style={{ width: '100%' }}
                size="small"
                placeholder="Unassigned"
                options={[
                  { value: 'unassign', label: <Text type="secondary">Unassign</Text> },
                  ...memberUsers.map((u) => ({ value: u.id, label: u.name })),
                ]}
              />
            </Col>
            <Col xs={24} sm={12}>
              <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4, textTransform: 'uppercase', fontWeight: 600 }}>Reporter</Text>
              <Space size={6}>
                <Avatar size={22} icon={<UserOutlined />} style={{ background: '#0052cc', fontSize: 11 }}>
                  {creator?.name?.charAt(0)?.toUpperCase()}
                </Avatar>
                <Text style={{ fontSize: 13 }}>{creator?.name || `User #${task.createdById}`}</Text>
              </Space>
            </Col>
            <Col xs={24} sm={12}>
              <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4, textTransform: 'uppercase', fontWeight: 600 }}>Created</Text>
              <Text style={{ fontSize: 13 }}>{formatDate(task.createdAt)}</Text>
            </Col>
            {task.updatedAt && (
              <Col xs={24} sm={12}>
                <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4, textTransform: 'uppercase', fontWeight: 600 }}>Last Updated</Text>
                <Text style={{ fontSize: 13 }}>{formatDate(task.updatedAt)}</Text>
              </Col>
            )}
          </Row>
        </div>

        {/* Comments + History section */}
        <div style={{ background: '#fff', borderRadius: 8, padding: '20px 28px', boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}>

          {/* Tab switcher */}
          <div style={{ display: 'flex', borderBottom: '2px solid #f0f0f0', marginBottom: 20 }}>
            {[
              { key: 'comments', icon: <MessageOutlined />, label: `Comments (${commentTotal})` },
              { key: 'history',  icon: <HistoryOutlined />, label: `Assignment History (${auditLog.length})` },
            ].map((tab) => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                style={{
                  background: 'none', border: 'none', cursor: 'pointer',
                  padding: '8px 16px', fontSize: 13, fontWeight: 500,
                  color: activeTab === tab.key ? '#0052cc' : '#5e6c84',
                  borderBottom: activeTab === tab.key ? '2px solid #0052cc' : '2px solid transparent',
                  marginBottom: -2, display: 'flex', alignItems: 'center', gap: 6,
                }}
              >
                {tab.icon} {tab.label}
              </button>
            ))}
          </div>

          {/* ── Comments Tab ───────────────────────────────────────────────── */}
          {activeTab === 'comments' && (
            <div>
              {/* Add comment box */}
              <div style={{ display: 'flex', gap: 12, marginBottom: 24 }}>
                <Avatar size={34} icon={<UserOutlined />} style={{ background: '#0052cc', flexShrink: 0 }}>
                  {currentUser?.name?.charAt(0)?.toUpperCase()}
                </Avatar>
                <div style={{ flex: 1 }}>
                  <TextArea
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder="Add a comment… (Ctrl+Enter to submit)"
                    autoSize={{ minRows: 2, maxRows: 5 }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleAddComment()
                    }}
                  />
                  <div style={{ textAlign: 'right', marginTop: 8 }}>
                    <Button
                      type="primary"
                      icon={<SendOutlined />}
                      onClick={handleAddComment}
                      loading={submitting}
                      disabled={!commentText.trim()}
                    >
                      Save
                    </Button>
                  </div>
                </div>
              </div>

              <Divider style={{ margin: '0 0 20px' }} />

              {/* Comment list */}
              {commentLoading ? (
                <div style={{ textAlign: 'center', padding: 40 }}><Spin /></div>
              ) : comments.length === 0 ? (
                <Empty description="No comments yet" image={Empty.PRESENTED_IMAGE_SIMPLE} />
              ) : (
                <>
                  <div style={{ marginBottom: 20 }}>
                    {comments.map((c) => {
                      const author = allUsers.find((u) => u.id === c.authorId)
                      return (
                        <div key={c.id} style={{ display: 'flex', gap: 12, marginBottom: 20 }}>
                          <Avatar size={32} icon={<UserOutlined />} style={{ background: '#0052cc', flexShrink: 0 }}>
                            {author?.name?.charAt(0)?.toUpperCase()}
                          </Avatar>
                          <div style={{ flex: 1 }}>
                            <Space size={8} style={{ marginBottom: 6 }}>
                              <Text strong style={{ fontSize: 13 }}>
                                {author?.name || `User #${c.authorId}`}
                              </Text>
                              <Text type="secondary" style={{ fontSize: 12 }}>
                                {formatDate(c.createdAt)}
                              </Text>
                            </Space>
                            <div style={{
                              background: '#f4f5f7',
                              borderRadius: '0 8px 8px 8px',
                              padding: '10px 14px',
                              fontSize: 13,
                              color: '#172b4d',
                              wordBreak: 'break-word',
                              whiteSpace: 'pre-wrap',
                              lineHeight: '1.6',
                            }}>
                              {c.content}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  {/* Pagination — only shown when there are multiple pages */}
                  {commentTotal > COMMENT_PAGE_SIZE && (
                    <div style={{ textAlign: 'center', paddingTop: 8 }}>
                      <Pagination
                        current={commentPage}
                        pageSize={COMMENT_PAGE_SIZE}
                        total={commentTotal}
                        onChange={handleCommentPageChange}
                        showSizeChanger={false}
                        showTotal={(total) => `${total} comments`}
                        size="small"
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ── Assignment History Tab ─────────────────────────────────────── */}
          {activeTab === 'history' && (
            auditLog.length === 0 ? (
              <Empty description="No assignment history" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <Timeline
                items={auditLog.map((entry) => {
                  const entryAssignee   = allUsers.find((u) => u.id === entry.assigneeId)
                  const entryAssignedBy = allUsers.find((u) => u.id === entry.assignedById)
                  return {
                    color: entry.unassignedAt ? '#97a0af' : '#0052cc',
                    children: (
                      <div style={{ paddingBottom: 4 }}>
                        <Space size={6} wrap>
                          <Avatar size={20} icon={<UserOutlined />} style={{ background: '#0052cc', fontSize: 10 }}>
                            {entryAssignee?.name?.charAt(0)?.toUpperCase()}
                          </Avatar>
                          <Text strong style={{ fontSize: 13 }}>
                            {entryAssignee?.name || `User #${entry.assigneeId}`}
                          </Text>
                          <Text type="secondary" style={{ fontSize: 12 }}>assigned by</Text>
                          <Text style={{ fontSize: 13 }}>
                            {entryAssignedBy?.name || `User #${entry.assignedById}`}
                          </Text>
                        </Space>
                        <div style={{ marginTop: 4 }}>
                          <Text type="secondary" style={{ fontSize: 11 }}>
                            {formatDate(entry.assignedAt)}
                            {entry.unassignedAt
                              ? ` → unassigned ${formatDate(entry.unassignedAt)}`
                              : ' (current)'}
                          </Text>
                        </div>
                      </div>
                    ),
                  }
                })}
              />
            )
          )}
        </div>
      </div>

      {/* ── Edit Task Modal ───────────────────────────────────────────────────── */}
      <Modal
        title="Edit task"
        open={editOpen}
        onOk={handleEditSubmit}
        onCancel={() => setEditOpen(false)}
        okText="Save"
        width={520}
        destroyOnClose
      >
        <Form form={editForm} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item name="title" label="Title" rules={[{ required: true }]}>
            <Input maxLength={300} />
          </Form.Item>
          <Form.Item name="description" label="Description">
            <Input.TextArea rows={4} maxLength={2000} />
          </Form.Item>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="status" label="Status">
                <Select options={Object.entries(STATUS_LABELS).map(([k, v]) => ({ value: k, label: v }))} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="priority" label="Priority">
                <Select options={['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((v) => ({ value: v, label: v }))} />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Modal>
    </div>
  )
}
