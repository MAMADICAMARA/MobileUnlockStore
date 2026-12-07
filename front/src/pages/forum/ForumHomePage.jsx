// src/pages/forum/ForumHomePage.jsx
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquare, ChevronRight, Users, Hash } from 'lucide-react';
import forumService from '../../services/forumService';

const ICON_MAP = {
  MessageSquare, Hash, Users,
};

const ForumHomePage = () => {
  const [categories, setCategories] = useState([]);
  const [loading, setLoading]       = useState(true);
  const [error, setError]           = useState('');

  useEffect(() => {
    forumService.getCategories()
      .then(res => setCategories(res.data?.data || []))
      .catch(() => setError('Impossible de charger les catégories.'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="max-w-4xl mx-auto px-4 py-10 space-y-8">
      {/* Header */}
      <div className="space-y-1">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Forum communautaire</h1>
        <p className="text-gray-500 dark:text-gray-400">Posez vos questions, partagez vos expériences avec la communauté.</p>
      </div>

      {loading && (
        <div className="space-y-3">
          {[1,2,3].map(i => (
            <div key={i} className="h-20 rounded-xl bg-gray-100 dark:bg-white/5 animate-pulse" />
          ))}
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 rounded-xl border border-red-200 dark:border-red-800">
          {error}
        </div>
      )}

      {!loading && !error && categories.length === 0 && (
        <div className="text-center py-16 text-gray-400">
          <MessageSquare className="w-12 h-12 mx-auto mb-3 opacity-30" />
          <p>Aucune catégorie pour l'instant.</p>
        </div>
      )}

      {/* Liste catégories */}
      <div className="divide-y divide-gray-100 dark:divide-white/10 rounded-xl border border-gray-200 dark:border-white/10 overflow-hidden bg-white dark:bg-white/5">
        {categories.map(cat => {
          const Icon = ICON_MAP[cat.icon] || MessageSquare;
          return (
            <Link
              key={cat._id}
              to={`/forum/${cat.slug}`}
              className="flex items-center gap-4 px-5 py-4 hover:bg-gray-50 dark:hover:bg-white/8 transition-colors group"
            >
              <div className="w-11 h-11 rounded-xl bg-blue-100 dark:bg-blue-500/20 flex items-center justify-center flex-shrink-0">
                <Icon className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-gray-900 dark:text-white truncate">{cat.name}</p>
                {cat.description && (
                  <p className="text-sm text-gray-500 dark:text-gray-400 truncate">{cat.description}</p>
                )}
              </div>
              <div className="flex items-center gap-4 flex-shrink-0">
                <span className="text-sm text-gray-500 dark:text-gray-400">
                  <span className="font-medium text-gray-700 dark:text-gray-300">{cat.threadCount ?? 0}</span> sujet{cat.threadCount !== 1 ? 's' : ''}
                </span>
                <ChevronRight className="w-4 h-4 text-gray-400 group-hover:text-gray-600 dark:group-hover:text-gray-200 transition-colors" />
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
};

export default ForumHomePage;
