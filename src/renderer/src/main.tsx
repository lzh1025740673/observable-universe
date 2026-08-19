import React from 'react'
import ReactDOM from 'react-dom/client'
import { loader } from '@monaco-editor/react'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api'
import MonacoWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import App from './App'
import './styles.css'
import 'katex/dist/katex.min.css'

self.MonacoEnvironment = { getWorker: () => new MonacoWorker() }
monaco.languages.register({ id: 'latex', extensions: ['.tex', '.sty', '.cls'], aliases: ['LaTeX', 'latex'] })
monaco.languages.setMonarchTokensProvider('latex', {
  tokenizer: {
    root: [
      [/%.*$/, 'comment'],
      [/\\(?:begin|end)(?=\{)/, 'keyword'],
      [/\\(?:documentclass|usepackage|newcommand|renewcommand|DeclareMathOperator|section|subsection|paragraph|label|ref|eqref|cite)\b/, 'keyword'],
      [/\\[a-zA-Z@]+\*?/, 'type.identifier'],
      [/\$\$?|\\\[|\\\]|\\\(|\\\)/, 'string'],
      [/[{}\[\]()]/, '@brackets'],
      [/[&_^~#]/, 'operator'],
      [/\d+(?:\.\d+)?/, 'number']
    ]
  }
})
loader.config({ monaco })

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>)
