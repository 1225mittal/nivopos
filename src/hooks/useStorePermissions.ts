import { useStoreAuthContext } from '../context/AuthContext';

export const useStorePermissions = () => {
  return useStoreAuthContext();
};

export default useStorePermissions;
