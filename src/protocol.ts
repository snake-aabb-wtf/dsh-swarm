export type Role = 'coordinator' | 'worker' | 'verifier' | 'monitor'
export type Status = 'working' | 'waiting' | 'killed'
export interface Member {
  name: string
  role: Role
  status: Status
  group?: string
  brief: string
  session?: string
  model?: string
  error?: string
}
export interface Post {
  id: number
  at: number
  from: string
  to: string[]
  text: string
  kind: 'brief' | 'message' | 'delivery' | 'done' | 'system' | 'review'
  verdict?: 'pass' | 'changes'
}
export interface Snapshot {
  requireDelivery?: boolean
  id: string
  title: string
  task: string
  started: number
  phase: 'live' | 'done' | 'stopped'
  members: Member[]
  posts: Post[]
}
