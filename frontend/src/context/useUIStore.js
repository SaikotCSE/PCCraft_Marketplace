// useUIStore — UI state that more than one part of the layout needs.
import { create } from 'zustand';

export const useUIStore = create((set) => ({
  isMobileNavOpen: false,
  toggleMobileNav: () => set((s) => ({ isMobileNavOpen: !s.isMobileNavOpen })),
  closeMobileNav: () => set({ isMobileNavOpen: false }),

  isCartDrawerOpen: false,
  toggleCartDrawer: () => set((s) => ({ isCartDrawerOpen: !s.isCartDrawerOpen })),
  closeCartDrawer: () => set({ isCartDrawerOpen: false }),

  // For the offline banner.
  isOnline: navigator.onLine,
  setOnline: (isOnline) => set({ isOnline }),
}));

export default useUIStore;
