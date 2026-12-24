// InfoPage — the frame of the help and legal pages: a title and sections.
import PageMeta from '@components/common/PageMeta';

const InfoPage = ({ title, intro, sections }) => {
  return (
    <article className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <PageMeta title={title} />
      <h1 className="font-heading text-3xl font-bold text-text-primary">{title}</h1>
      {intro && <p className="mt-3 text-text-secondary">{intro}</p>}
      {sections.map(({ heading, body }) => (
        <section key={heading} className="mt-8">
          <h2 className="font-heading text-lg font-semibold text-text-primary">{heading}</h2>
          <div className="mt-2 space-y-3 text-sm leading-relaxed text-text-secondary">{body}</div>
        </section>
      ))}
    </article>
  );
};

export default InfoPage;
