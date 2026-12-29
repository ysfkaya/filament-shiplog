<?php

namespace Ysfkaya\ShipLog\Contracts;

use Illuminate\Support\Collection;
use Ysfkaya\ShipLog\Data\Release;

interface ChangelogRepository
{
    /**
     * Every release the driver knows about, newest first.
     *
     * @return Collection<int, Release>
     */
    public function all(): Collection;

    public function find(string $version): ?Release;

    /**
     * An opaque token that changes whenever the changelog changes, cheap
     * enough to compute on every page. It only tells the timeline when to
     * look for unread releases; an empty string means there is nothing to
     * look for.
     */
    public function signature(): string;
}
