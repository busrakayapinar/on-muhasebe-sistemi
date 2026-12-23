'use client';

import { useEffect, useState } from 'react';
import { LoadError, Loading } from '@/components/states';
import { useRouter } from '@/i18n/navigation';
import { useMe, useSessionChange } from '@/lib/session';
import { MfaSetup } from './mfa-setup';
import { MfaVerify } from './mfa-verify';

export default function MfaPage() {
  const me = useMe();
  const router = useRouter();
  const changeSession = useSessionChange();
  // Kurulum bitince durum değişir; kurtarma kodları görülene kadar ekran yerinde kalmalı.
  const [settingUp, setSettingUp] = useState(false);
  const state = me.data?.mfa.state;
  const leave = !settingUp && (me.data === null || state === 'VERIFIED');

  useEffect(() => {
    if (leave) router.replace('/');
  }, [leave, router]);

  if (me.isError) return <LoadError onRetry={() => void me.refetch()} />;
  if (state === 'VERIFY_REQUIRED') return <MfaVerify onDone={() => changeSession('/')} />;
  if (settingUp || state === 'SETUP_REQUIRED' || state === 'NOT_REQUIRED') {
    return <MfaSetup onStart={() => setSettingUp(true)} onDone={() => changeSession('/')} />;
  }
  return <Loading />;
}
