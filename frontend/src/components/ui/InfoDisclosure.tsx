import {Info} from 'lucide-react';

export function InfoDisclosure({label, children}: {label: string; children: string}) {
  return <details className="text-xs text-muted-foreground">
    <summary aria-label={label} className="absolute right-1 top-1 flex size-8 cursor-pointer list-none items-center justify-center rounded-md hover:bg-muted focus-visible:outline focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
      <Info size={16} aria-hidden="true"/>
    </summary>
    <p className="px-2 pb-2 pt-1 leading-relaxed">{children}</p>
  </details>;
}
