import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Card, Empty, ErrorState, Loading, StatusBadge } from '@/components/common/UI';
import { spacing, useTheme } from '@/constants/theme';

export function EventLoading() {
  return <Loading variant="detail" label="Loading event information…"/>;
}

export function EventError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <ErrorState message={message} onRetry={onRetry}/>;
}

export function EventEmpty({ title, detail }: { title: string; detail: string }) {
  return <Empty title={title} detail={detail}/>;
}

export function EventCard({ title, detail, status, onPress }: { title: string; detail: string; status?: string; onPress?: () => void }) {
  const {colors}=useTheme(); return <Card onPress={onPress} accessibilityLabel={onPress?`${title}, ${status||detail}`:undefined}><View style={s.cardHeader}><Text style={[s.cardTitle,{color:colors.text}]}>{title}</Text>{status?<StatusBadge status={status}/>:null}</View><Text style={[s.muted,{color:colors.secondary}]}>{detail}</Text></Card>;
}

export function EventHeading({ children }: { children: string }) { const {colors}=useTheme();return <Text accessibilityRole="header" style={[s.heading,{color:colors.text}]}>{children}</Text>; }
export function EventText({ children, muted = false }: { children: string; muted?: boolean }) { const {colors}=useTheme();return <Text style={[s.body,{color:muted?colors.secondary:colors.text}]}>{children}</Text>; }

const s = StyleSheet.create({
  muted:{fontSize:14,lineHeight:20},body:{fontSize:15,lineHeight:21},heading:{fontSize:19,fontWeight:'800',marginTop:spacing.sm},cardHeader:{flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between',gap:spacing.sm},cardTitle:{flex:1,fontWeight:'700',fontSize:16}
});
