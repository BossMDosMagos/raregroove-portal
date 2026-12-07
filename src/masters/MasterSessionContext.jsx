import React, { createContext, useContext } from 'react';

/** Sessão compartilhada do MasterOn Studio (mesmo Supabase do portal). */
export const MasterSessionContext = createContext(null);

export function useMasterSession() {
  return useContext(MasterSessionContext) || {};
}

export function MasterSessionProvider({ value, children }) {
  return <MasterSessionContext.Provider value={value}>{children}</MasterSessionContext.Provider>;
}
