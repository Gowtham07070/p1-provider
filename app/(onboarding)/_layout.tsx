import { Redirect, Stack } from 'expo-router';
import { Loading } from '@/components/common/UI';
import { useAuth } from '@/providers/AuthProvider';

export default function OnboardingLayout(){const {ready,user}=useAuth();if(!ready)return <Loading variant="blank" label="Checking your session…"/>;if(!user)return <Redirect href="/(auth)/welcome"/>;return <Stack screenOptions={{headerShown:false}}/>}
