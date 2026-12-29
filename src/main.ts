import { createApp } from 'vue'
import App from './App.vue'
import { reportError, watchWindowErrors } from './shared/lib/errorReport'
import './styles/main.css'

const app = createApp(App)

app.config.errorHandler = (error, _instance, info) => {
  console.error(`[DevMeAi] Unhandled Vue error (${info}):`, error)
  reportError('vue', error)
}

watchWindowErrors()
app.mount('#app')
