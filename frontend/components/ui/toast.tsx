import { Toast } from '@animate-ui/react/primitives/base-ui/toast';
import { CheckCircle2, CircleAlert, Info, TriangleAlert, X } from 'lucide-react';

const manager = Toast.createToastManager();
type Kind = 'success' | 'error' | 'info' | 'warning';
type Options = {description?: string; duration?: number; id?: string};

function notify(type: Kind) {
  return (title: string, options: Options = {}) => manager.add({
    type, title, description: options.description, timeout: options.duration ?? (type === 'error' ? 7000 : 4000),
    id: options.id, priority: type === 'error' ? 'high' : 'low',
  });
}

export const toast = {success: notify('success'), error: notify('error'), warning: notify('warning'), info: notify('info'), message: notify('info')};

const styles = {
  success: [CheckCircle2, 'text-emerald-600'],
  error: [CircleAlert, 'text-destructive'],
  warning: [TriangleAlert, 'text-amber-600'],
  info: [Info, 'text-primary'],
} as const;

function Messages() {
  const {toasts} = Toast.useToastManager();
  return toasts.map(item => {
    const [Icon, color] = styles[item.type as Kind] ?? styles.info;
    return <Toast.Root key={item.id} toast={item} className="pointer-events-auto absolute bottom-0 right-0 z-[calc(1000-var(--toast-index))] w-full rounded-2xl border bg-popover text-popover-foreground shadow-lg [--gap:0.75rem]">
      <Toast.Content className="flex items-start gap-3 p-4 data-behind:opacity-0 data-expanded:opacity-100">
        <Icon aria-hidden className={'mt-0.5 size-5 shrink-0 '+color}/>
        <div className="min-w-0 flex-1"><Toast.Title className="text-sm font-semibold"/><Toast.Description className="break-words text-sm text-muted-foreground"/></div>
        <Toast.Close aria-label="Dismiss notification" className="rounded p-1 hover:bg-muted"><X className="size-4"/></Toast.Close>
      </Toast.Content>
    </Toast.Root>;
  });
}

export function Toaster() {
  return <Toast.Provider toastManager={manager} limit={3}><Toast.Portal>
    <Toast.Viewport className="pointer-events-none fixed inset-x-4 bottom-4 z-[10000] mx-auto max-w-sm sm:left-auto sm:w-full"><Messages/></Toast.Viewport>
  </Toast.Portal></Toast.Provider>;
}
