export type TodoStatus = 'pending' | 'in_progress' | 'completed'
export type Todo = { id: string; text: string; status: TodoStatus }

declare module 'claude-code' {
  interface PluginState {
    'helper-desk': {
      todos: Shaped<Todo[]>
      blink: boolean
      ends: Shaped<Record<string, number>>
    }
  }
}
