import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    rolldownOptions: {
      onwarn(warning, warn) {
        // This is a client-only bundle. React Server Component directives on
        // lucide icons have no effect.
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE' && warning.message.includes('lucide-react')) return
        warn(warning)
      }
    }
  }
})
