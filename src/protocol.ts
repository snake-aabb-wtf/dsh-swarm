export type Role = 'coordinator' | 'worker' | 'verifier' | 'monitor'
export type Status = 'working' | 'waiting' | 'killed'
export interface Usage {
  input: number
  output: number
  cached?: number
  requests: number
  missing?: number
  ms: number
  since?: number
  lastSeq?: number
  lastAt?: number
  omittedCache?: number
  lastBill?: { key: string, input: number, output: number, cached?: number }
}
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
  usage?: Record<string, Usage>
  ended?: number
  requireDelivery?: boolean
  id: string
  title: string
  task: string
  started: number
  phase: 'live' | 'done' | 'stopped'
  members: Member[]
  posts: Post[]
}
