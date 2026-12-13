'use client';

import { createContext, useContext, type ReactNode } from 'react';

// Only controls the menu. Admin pages and APIs check each request independently.
const AdminVisibility = createContext(false);

export function AdminVisibilityProvider({ visible, children }: { visible: boolean; children: ReactNode }) {
  return <AdminVisibility.Provider value={visible}>{children}</AdminVisibility.Provider>;
}

export function useAdminVisibility() {
  return useContext(AdminVisibility);
}
