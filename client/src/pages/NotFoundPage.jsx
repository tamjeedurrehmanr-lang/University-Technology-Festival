import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <div className="page-wrap empty-large">
      <p className="eyebrow">404 · PAGE NOT FOUND</p>
      <h1>This page isn’t on the programme.</h1>
      <p>It may have moved or the link may be incorrect.</p>
      <Link className="button button-dark" to="/">Return Home <ArrowRight size={17} /></Link>
    </div>
  );
}
