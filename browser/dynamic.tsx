import { lazy, Suspense, type ComponentType } from "react"

export default function dynamic<Props extends object>(load: () => Promise<{ default: ComponentType<Props> } | ComponentType<Props>>, options?: { loading?: ComponentType; ssr?: boolean }) {
  const Component = lazy(async () => {
    const loaded = await load()
    return typeof loaded === "object" && "default" in loaded ? loaded : { default: loaded }
  })
  const Loading = options?.loading
  return function DynamicComponent(props: Props) {
    return <Suspense fallback={Loading ? <Loading /> : null}><Component {...props} /></Suspense>
  }
}
