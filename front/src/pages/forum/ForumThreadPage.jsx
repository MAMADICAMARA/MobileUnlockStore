// src/pages/forum/ForumThreadPage.jsx
import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import forumService from '../../services/forumService';
import ForumPost from '../../components/forum/ForumPost';

const ForumThreadPage = () => {
  const { id }   = useParams();
  const navigate = useNavigate();

  const [thread, setThread] = useState(null);
  const [error, setError]   = useState('');

  useEffect(() => {
    setThread(null);
    setError('');
    forumService.getThread(id, { limit: 1 })
      .then(res => setThread(res.data.data.thread))
      .catch(() => setError('Impossible de charger la discussion.'));
  }, [id]);

  if (error) return (
    <div style={{ background: '#070b1a', minHeight: '100vh' }}>
      <div className="max-w-3xl mx-auto px-4 py-10">
        <div
          className="p-4 rounded-xl border text-sm"
          style={{ background: 'rgba(239,68,68,0.1)', borderColor: 'rgba(239,68,68,0.3)', color: '#f87171' }}
        >
          {error}
        </div>
      </div>
    </div>
  );

  return (
    <div style={{ background: '#070b1a', minHeight: '100vh' }}>

      {/* breadcrumb bar */}
      <div
        className="border-b"
        style={{
          background: 'rgba(255,255,255,0.02)',
          borderColor: 'rgba(255,255,255,0.08)',
        }}
      >
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-2 text-xs text-gray-500">
          <button
            onClick={() => navigate('/forum')}
            className="hover:text-blue-400 flex items-center gap-1 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Forum
          </button>
          {thread?.category && (
            <>
              <span>/</span>
              <Link
                to={`/forum/${thread.category.slug}`}
                className="hover:text-blue-400 transition-colors"
              >
                {thread.category.name}
              </Link>
            </>
          )}
          {thread && (
            <>
              <span>/</span>
              <span className="text-gray-300 truncate max-w-[200px]">{thread.title}</span>
            </>
          )}
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 py-8 space-y-5">

        {thread
          ? <ForumPost key={thread._id} thread={thread} full />
          : <div className="h-48 rounded-xl animate-pulse bg-white/[0.04]" />}
      </div>
    </div>
  );
};

export default ForumThreadPage;
