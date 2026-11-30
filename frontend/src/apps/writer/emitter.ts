import mitt from 'mitt'

type WriterEvents = {
  'print-file': undefined
}

const emitter = mitt<WriterEvents>()
export default emitter
