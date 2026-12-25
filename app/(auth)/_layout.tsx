import { Stack } from 'expo-router';
import { Loading } from '@/components/common/UI';
import { useAuth } from '@/providers/AuthProvider';

/** After sign-out the router opens this group with no screen named; start it on the welcome screen. */
export const unstable_settings = { initialRouteName: 'welcome' };

// The root Stack.Protected guard moves a signed-in partner out of this group; a Redirect here as well raced it.
export default function AuthLayout(){const {ready}=useAuth();if(!ready)return <Loading variant="blank" label="Checking your session…"/>;return <Stack screenOptions={{headerShown:false}}><Stack.Screen name="welcome"/><Stack.Screen name="login" options={{animation:'none'}}/><Stack.Screen name="register" options={{animation:'none'}}/><Stack.Screen name="verify-email" options={{animation:'none'}}/></Stack>}
