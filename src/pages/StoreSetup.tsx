import React from 'react';
import { StoreSettings } from './StoreSettings';
import { StoreProfile } from '../types';

export interface StoreSetupProps {
  currentUser: any;
  userProfile: StoreProfile | null;
  onProfileUpdated: (updated: StoreProfile) => void;
}

export const StoreSetup: React.FC<StoreSetupProps> = (props) => {
  return <StoreSettings {...props} />;
};

export { StoreSettings };
export default StoreSetup;
