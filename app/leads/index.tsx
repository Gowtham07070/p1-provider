import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Empty, ErrorState, Loading, ScreenHeader, StatusBadge } from '@/components/common/UI';
import { spacing, useTheme } from '@/constants/theme';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/services/api';
import { leads } from '@/services/client';
import type { LeadInvitation } from '@/services/types';

const terminal = new Set(['DECLINED','EXPIRED','CLOSED','QUOTED']);
export default function LeadInvitations() {
  const { colors } = useTheme();
  const { user } = useAuth();
  const [items,setItems] = useState<LeadInvitation[]>([]);
  const [error,setError] = useState('');
  const [loading,setLoading] = useState(true);
  const [reload,setReload] = useState(0);
  const [refreshing,setRefreshing] = useState(false);
  const [showClosed,setShowClosed] = useState(false);
  useFocusEffect(useCallback(()=>{
    const controller = new AbortController();
    const owner = user?.id;
    if (!owner) {setItems([]);setLoading(false);return ()=>controller.abort();}
    setError('');
    leads.list({signal:controller.signal}).then(result=>{
      if (!controller.signal.aborted && owner===user?.id) {
        if (!Array.isArray(result)) throw new Error('Invalid lead invitation list received.');
        setItems(result);
      }
    }).catch(cause=>{if(!controller.signal.aborted)setError(friendlyError(cause))})
      .finally(()=>{if(!controller.signal.aborted){setLoading(false);setRefreshing(false)}});
    return ()=>controller.abort();
  },[user?.id,reload]));
  const visible=useMemo(()=>items.filter(item=>{
    const expired=Date.parse(item.expiresAt)<=Date.now();
    const closed=terminal.has(item.status)||expired;
    return showClosed?closed:!closed;
  }),[items,showClosed]);
  const retry=()=>{setRefreshing(true);setReload(v=>v+1)};
  if(loading&&!items.length&&!error) return <Loading label="Loading lead invitations…"/>;
  if(error&&!items.length) return <ErrorState message={error} onRetry={retry}/>;
  return <SafeAreaView style={[s.safe,{backgroundColor:colors.background}]} edges={['top']}>
    <FlatList data={visible} keyExtractor={item=>item.id} contentContainerStyle={s.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={retry} tintColor={colors.primary}/>}
      ListHeaderComponent={<View style={{gap:spacing.md}}>
        <Button title="‹ Back to enquiries" tone="outline" onPress={()=>router.back()}/>
        <ScreenHeader title="Lead invitations" detail="Requests Keystone has assigned to your business. Reply before the invitation expires."/>
        <View style={s.row}>
          <View style={{flex:1}}><Button title="Active" tone={!showClosed?'primary':'outline'} onPress={()=>setShowClosed(false)}/></View>
          <View style={{flex:1}}><Button title="Closed" tone={showClosed?'primary':'outline'} onPress={()=>setShowClosed(true)}/></View>
        </View>
        {error?<Text accessibilityRole="alert" style={{color:colors.danger}}>{error}</Text>:null}
      </View>}
      renderItem={({item})=><Card onPress={()=>router.push(`/leads/${item.id}` as never)} accessibilityLabel={`Open invitation ${item.id} ${item.status}`}>
        <Text style={[s.heading,{color:colors.text}]}>{typeof item.requestSnapshot?.eventType==='string'?item.requestSnapshot.eventType:'Event service request'}</Text>
        <Text style={{color:colors.secondary}}>{typeof item.requestSnapshot?.city==='string'?item.requestSnapshot.city:'Location not provided'} · Wave {item.wave}</Text>
        <StatusBadge status={Date.parse(item.expiresAt)<=Date.now()&&!terminal.has(item.status)?'EXPIRED':item.status}/>
        <Text style={{color:colors.secondary}}>Reply by {new Date(item.expiresAt).toLocaleString()}</Text>
      </Card>}
      ListEmptyComponent={<Empty title={showClosed?'No closed invitations':'No active invitations'} detail="New eligible customer leads will appear here when Keystone invites your business."/>}
    />
  </SafeAreaView>;
}
const s=StyleSheet.create({safe:{flex:1},content:{padding:spacing.lg,gap:spacing.md,flexGrow:1},row:{flexDirection:'row',gap:spacing.sm},heading:{fontSize:16,fontWeight:'800'}});
