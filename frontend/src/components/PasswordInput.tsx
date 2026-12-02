import {useState, type InputHTMLAttributes} from 'react';
import {Eye, EyeOff} from 'lucide-react';

export function PasswordInput({className = '', ...props}: InputHTMLAttributes<HTMLInputElement>) {
  const [visible, setVisible] = useState(false);
  return <span className="relative block">
    <input {...props} type={visible ? 'text' : 'password'} className={`${className} w-full pr-11`} />
    <button type="button" aria-label={`${visible ? 'Hide' : 'Show'} ${props['aria-label'] || 'password'}`} aria-pressed={visible} onClick={() => setVisible(value => !value)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground" >
      {visible ? <EyeOff size={18} aria-hidden="true"/> : <Eye size={18} aria-hidden="true"/>}
    </button>
  </span>;
}
