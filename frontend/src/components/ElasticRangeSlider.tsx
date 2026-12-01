import {Slider} from '@/components/ui/slider';

// Two-handle adaptation of React Bits Elastic Slider's rubber-band interaction.
// https://reactbits.dev/c/components/elastic-slider — see react-bits.LICENSE.txt.
export function ElasticRangeSlider({value, onChange, disabled, label}: {
  value:number[]; onChange:(value:number[])=>void; disabled?:boolean; label:string;
}) {
  return <div className="px-3 py-2">
      <Slider value={value} onValueChange={onChange} min={0} max={100} step={1} minStepsBetweenValues={0} disabled={disabled}
        getAriaLabel={index=>`${index===0?'Minimum':'Maximum'} ${label}`} getAriaValueText={(_,score)=>`${score}%`}
      />
    <div aria-hidden="true" className="flex justify-between text-xs text-muted-foreground"><span>0%</span><span>25%</span><span>50%</span><span>75%</span><span>100%</span></div>
  </div>;
}
