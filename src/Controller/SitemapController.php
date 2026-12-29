<?php

namespace App\Controller;

use App\Entity\Initiative;
use App\Enum\InitiativeEnum;
use Doctrine\Persistence\ManagerRegistry;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Annotation\Route;
use Symfony\Component\Routing\Generator\UrlGeneratorInterface;

/**
 * XML sitemap for search engines: the public static pages, the category listings
 * and every active or finished initiative (drafts and deleted ones are left out).
 */
class SitemapController extends AbstractController
{
    /** Public pages without parameters. */
    private const STATIC_ROUTES = ['homepage', 'faq', 'rules', 'parliament', 'general_assembly', 'legal_notice', 'privacy', 'disclaimer'];

    /** Category listings show active initiatives, except "past" and "program" which show finished ones. */
    private const FINISHED_TYPES = [InitiativeEnum::TYPE_PAST, InitiativeEnum::TYPE_PROGRAM];

    private $managerRegistry;

    public function __construct(ManagerRegistry $managerRegistry)
    {
        $this->managerRegistry = $managerRegistry;
    }

    /**
     * @Route("/sitemap.xml", name="sitemap", methods={"GET"})
     */
    public function sitemapAction(): Response
    {
        $rows = $this->managerRegistry->getManager()->createQuery(
            'SELECT i.id, i.slug, i.type, i.state, i.createdAt, i.updatedAt, c.id AS categoryId, c.slug AS categorySlug
             FROM ' . Initiative::class . ' i JOIN i.category c
             WHERE i.state IN (:states)
             ORDER BY i.id ASC'
        )->setParameter('states', [InitiativeEnum::STATE_ACTIVE, InitiativeEnum::STATE_FINISHED])
            ->getArrayResult();

        $urls = [];
        foreach (self::STATIC_ROUTES as $route) {
            $urls[] = $this->entry($this->url($route));
        }
        foreach (['future', 'current', 'past', 'program', 'article'] as $type) {
            $urls[] = $this->entry($this->url('category_index', ['type' => $type]));
        }

        $categories = [];
        foreach ($rows as $row) {
            $type = InitiativeEnum::getTypeName((int) $row['type']);
            $listed = in_array((int) $row['type'], self::FINISHED_TYPES, true)
                ? (int) $row['state'] === InitiativeEnum::STATE_FINISHED
                : (int) $row['state'] === InitiativeEnum::STATE_ACTIVE;
            if ($listed && $row['categorySlug']) {
                $categories[$type . '/' . $row['categoryId']] = $this->url('category_type', [
                    'type' => $type,
                    'id' => $row['categoryId'],
                    'slug' => $row['categorySlug'],
                ]);
            }
        }
        foreach ($categories as $url) {
            $urls[] = $this->entry($url);
        }

        foreach ($rows as $row) {
            $url = $this->url('initiative_show', ['id' => $row['id'], 'slug' => $row['slug']]);
            $urls[] = $this->entry($url, $row['updatedAt'] ?? $row['createdAt']);
        }

        $xml = '<?xml version="1.0" encoding="UTF-8"?>' . "\n"
            . '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' . "\n"
            . implode("\n", $urls) . "\n"
            . '</urlset>' . "\n";

        $response = new Response($xml, Response::HTTP_OK, ['Content-Type' => 'application/xml; charset=UTF-8']);
        $response->setPublic();
        $response->setMaxAge(3600);

        return $response;
    }

    private function url(string $route, array $parameters = []): string
    {
        return $this->generateUrl($route, $parameters, UrlGeneratorInterface::ABSOLUTE_URL);
    }

    private function entry(string $url, ?\DateTimeInterface $lastModified = null): string
    {
        $entry = '<url><loc>' . htmlspecialchars($url, ENT_XML1) . '</loc>';
        if ($lastModified !== null) {
            $entry .= '<lastmod>' . $lastModified->format('Y-m-d') . '</lastmod>';
        }

        return $entry . '</url>';
    }
}
