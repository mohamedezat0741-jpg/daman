import { useState } from 'react';
import { ModuleShell } from '../common/ModuleShell';
import { AttendanceTerminalModal } from '../../components/AttendanceTerminalModal';

export function AttendanceTerminalPage() {
  const [isModalOpen, setIsModalOpen] = useState(true);

  return (
    <ModuleShell title="محطة حضور الموظفين" subtitle="سجل حضور وانصراف الموظفين بسرعة">
      <AttendanceTerminalModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />
    </ModuleShell>
  );
}