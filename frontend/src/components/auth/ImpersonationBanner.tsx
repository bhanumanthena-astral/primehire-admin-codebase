import {Button} from '@/components/ui/button';
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/authContext';
import { Eye, LogOut } from 'lucide-react';

export const ImpersonationBanner: React.FC = () => {
  const { impersonatingUser, exitViewAs } = useAuth();
  const navigate = useNavigate();

  if (!impersonatingUser) return null;

  return (
    <div className="bg-warning text-warning-foreground px-4 py-2 text-sm font-medium flex items-center justify-between shadow-sm sticky top-0 z-50">
      <div className="flex items-center gap-2">
        <Eye className="h-4 w-4" />
        <span>
          Viewing as <strong className="font-semibold">{impersonatingUser.name}</strong> ({impersonatingUser.role}) — Read-Only Session
        </span>
      </div>
      <Button variant="ghost"
        onClick={() => {
          exitViewAs();
          navigate('/', { replace: true, state: { openTeam: true } });
        }}
        className="flex items-center gap-1.5 px-2.5 py-1 bg-[var(--warning-soft)] text-warning rounded text-xs font-semibold hover:bg-background hover:text-warning transition-colors"
      >
        <LogOut className="h-3 w-3" />
        Exit View
      </Button>
    </div>
  );
};
