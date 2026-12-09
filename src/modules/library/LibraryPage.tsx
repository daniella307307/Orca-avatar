import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { activityBus } from '../../activity/bus';
import { trackRequest } from '../../activity/emitters';
import { Card } from '../../design/ui';
import p from '../pages.module.css';
import { ARTICLES, loadArticle, type Article } from './articles';

export default function LibraryPage() {
  const { slug } = useParams();
  return slug ? <ArticleView slug={slug} /> : <ArticleIndex />;
}

function ArticleIndex() {
  return (
    <div className={p.page}>
      <header className={p.header}>
        <div>
          <div className={p.eyebrow}>Module</div>
          <h1 className={p.title}>Library</h1>
        </div>
      </header>
      <div className={p.grid}>
        {ARTICLES.map((a) => (
          <Link key={a.slug} to={`/library/${a.slug}`} className={p.cardLink}>
            <Card>
              <h3>{a.title}</h3>
              <p className={p.muted}>{a.summary}</p>
              <span className={p.rowMeta}>{a.minutes} min read</span>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}

function ArticleView({ slug }: { slug: string }) {
  const [article, setArticle] = useState<Article | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setArticle(null);
    setFailed(false);
    trackRequest(activityBus, loadArticle(slug)).then(
      (a) => live && setArticle(a),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [slug]);

  useEffect(() => {
    if (!article) return;
    activityBus.emit({ type: 'reading.started' });
    return () => activityBus.emit({ type: 'reading.ended' });
  }, [article]);

  return (
    <div className={p.page}>
      <Link to="/library">← Library</Link>
      {failed && <div className={p.empty}>That article could not be found.</div>}
      {!article && !failed && <div className={p.muted}>Loading…</div>}
      {article && (
        <article className={p.article}>
          <h1 className={p.title}>{article.title}</h1>
          <p className={p.muted}>{article.minutes} min read</p>
          {article.body.map((para, i) => (
            <p key={i}>{para}</p>
          ))}
        </article>
      )}
    </div>
  );
}
