// Where a block of Home would be when its report couldn't be loaded; the other blocks still show.
import { TryAgain } from "@/components/home/TryAgain";
import { Icon } from "@/components/Icon";

export function CouldNotLoad({ title, titleId }: { title?: string; titleId?: string }) {
  return (
    <div className="notice notice--danger" role="alert">
      <Icon name="alert" />
      <div>
        {title && (
          <h2 className="notice__title" id={titleId}>
            {title}
          </h2>
        )}
        <p>Couldn&apos;t load this. Pull to refresh or tap Try again.</p>
      </div>
      <div className="notice__actions">
        <TryAgain />
      </div>
    </div>
  );
}
