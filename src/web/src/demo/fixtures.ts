// Local demo data for the UI shell only. Nothing here comes from, or is sent
// to, a backend or a model.

export type DemoMessage = {
  id: string
  role: 'user' | 'assistant'
  text: string
}

export type DemoConversation = {
  id: string
  title: string
  messages: DemoMessage[]
}

/** The planned initial model. The shell is not connected to it. */
export const DEMO_MODEL_NAME = 'NVIDIA Nemotron 3 Super 120B'

export const DEMO_REPLY =
  'Demo reply: no model is connected. Your message stays in this browser tab and is lost on reload.'

export const demoConversations: DemoConversation[] = [
  {
    id: 'demo-welcome',
    title: 'Demo: Welcome to the shell',
    messages: [
      { id: 'demo-welcome-1', role: 'user', text: 'What can this page do?' },
      {
        id: 'demo-welcome-2',
        role: 'assistant',
        text: 'This is sample text. The page shows the layout of a chat app: a conversation list, a message thread and a composer. It is not connected to any model or server.',
      },
    ],
  },
  {
    id: 'demo-long',
    title: 'Demo: A very long conversation title that has to be truncated in the list',
    messages: [
      { id: 'demo-long-1', role: 'user', text: 'How does long, unbroken text behave?' },
      {
        id: 'demo-long-2',
        role: 'assistant',
        text: `This is sample text. It should wrap instead of widening the page:\nhttps://example.com/${'averylongpathsegment'.repeat(8)}`,
      },
    ],
  },
]
