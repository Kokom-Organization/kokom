import { useQuery } from '@tanstack/react-query';
import { useChatApi, type Message } from './api.tsx';
import { VoiceNotePlayer as LocalAudio } from './VoiceNotePlayer.tsx';

export function VoicePlayer({ message }: { message: Message }) {
  const api = useChatApi();
  const voice = useQuery({
    queryKey: ['voice-note', message.id],
    queryFn: () => api.audio(message.id),
    staleTime: Infinity,
  });
  return (
    <div className="chat-voice">
      {voice.data ? (
        <LocalAudio blob={voice.data} durationMs={message.voice?.durationMs} />
      ) : (
        <div className="voice-loading" role="status">
          {voice.error ? (
            <button type="button" onClick={() => void voice.refetch()}>
              Retry voice note
            </button>
          ) : (
            'Loading voice note…'
          )}
        </div>
      )}
      {voice.error && <p role="alert">{voice.error.message}</p>}
    </div>
  );
}
