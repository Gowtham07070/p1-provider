import { Redirect, Stack } from 'expo-router';
import { Loading } from '@/components/common/UI';
import { useAuth } from '@/providers/AuthProvider';

export default function AuthLayout(){const {ready,user}=useAuth();if(!ready)return <Loading label="Checking your session…"/>;if(user)return <Redirect href="/(tabs)/dashboard"/>;return <Stack screenOptions={{headerShown:false}}/>}
