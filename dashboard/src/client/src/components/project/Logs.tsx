import React, { useContext, useMemo } from 'react';
import LogView, { LogFiles } from '../LogView';
import { projectLogs } from '../../utils/logSources';
import { CanCtx, IS_GUEST, PAPI } from './shared';

const Logs: React.FC<{ name: string; id?: number }> = ({ name, id }) => {
  const can = useContext(CanCtx), clear = can('control'), source = useMemo(() => projectLogs(PAPI, name, clear, IS_GUEST ? undefined : id), [name, clear, id]);
  return <><LogView source={source} guest={IS_GUEST} />{!IS_GUEST && id !== undefined && <LogFiles source={source} />}</>;
};
export default Logs;
